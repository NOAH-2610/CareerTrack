import { useEffect, useId, useRef, useState } from "react";

import { useAuth } from "../../auth/authContext";
import { ApiError } from "../../api/client";
import { createInterview, deleteInterview, getInterviews, updateInterview } from "../../api/interviews";
import DeleteInterviewDialog from "./DeleteInterviewDialog";
import type { Interview, InterviewType } from "../../types";
import {
    formatInterviewDateTime,
    toDateTimeLocalFromUtcIso,
    toUtcIsoFromDateTimeLocal,
} from "./applicationDateTime";
import "./ApplicationInterviewsPanel.css";

interface ApplicationInterviewsPanelProps {
    token: string | null | undefined;
    applicationId: number;
    onCountChange: (count: number | null) => void;
}

interface InterviewDraft {
    type: "" | InterviewType;
    scheduledAt: string;
    location: string;
    meetingUrl: string;
    notes: string;
}

type InterviewDraftField = keyof InterviewDraft;
type InterviewFieldErrors = Partial<Record<InterviewDraftField, string>>;

const INTERVIEW_NOTES_MAX_LENGTH = 10000;
const INTERVIEW_LOCATION_MAX_LENGTH = 500;

const interviewTypeOptions: Array<{ value: InterviewType; label: string }> = [
    { value: "PHONE", label: "Phone Interview" },
    { value: "TECHNICAL", label: "Technical Interview" },
    { value: "HR", label: "HR Interview" },
    { value: "MANAGERIAL", label: "Managerial Interview" },
    { value: "FINAL", label: "Final Interview" },
    { value: "OTHER", label: "Other Interview" },
];

const interviewTypeLabels: Record<InterviewType, string> = {
    PHONE: "Phone Interview",
    TECHNICAL: "Technical Interview",
    HR: "HR Interview",
    MANAGERIAL: "Managerial Interview",
    FINAL: "Final Interview",
    OTHER: "Other Interview",
};

function createEmptyDraft(): InterviewDraft {
    return {
        type: "",
        scheduledAt: "",
        location: "",
        meetingUrl: "",
        notes: "",
    };
}

function createDraftFromInterview(interview: Interview): InterviewDraft {
    return {
        type: interview.type,
        scheduledAt: toDateTimeLocalFromUtcIso(interview.scheduledAt) ?? "",
        location: interview.location ?? "",
        meetingUrl: interview.meetingUrl ?? "",
        notes: interview.notes ?? "",
    };
}

function getInterviewTypeLabel(type: InterviewType): string {
    return interviewTypeLabels[type] ?? type;
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError && error.message.trim()) {
        return error.message;
    }

    if (error instanceof Error && error.message.trim()) {
        return error.message;
    }

    return fallback;
}

function getSafeMeetingHref(value: string | null): string | null {
    if (!value) {
        return null;
    }

    const trimmed = value.trim();

    if (!trimmed) {
        return null;
    }

    try {
        const url = new URL(trimmed);

        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return null;
        }

        return url.toString();
    } catch {
        return null;
    }
}

function getDisplayText(value: string | null): string | null {
    if (typeof value !== "string") {
        return null;
    }

    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

function isInterviewType(value: string): value is InterviewType {
    return interviewTypeOptions.some((option) => option.value === value);
}

function normalizeLocation(value: string): string | null {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

function validateMeetingUrl(value: string): { value: string | null; error: string | null } {
    const trimmed = value.trim();

    if (!trimmed) {
        return { value: null, error: null };
    }

    try {
        const url = new URL(trimmed);
        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return {
                value: null,
                error: "Meeting URL must use http:// or https://.",
            };
        }

        return { value: trimmed, error: null };
    } catch {
        return {
            value: null,
            error: "Enter a valid meeting URL (for example, https://meet.example.com).",
        };
    }
}

function sortInterviewsBySchedule(items: Interview[]): Interview[] {
    return [...items].sort((left, right) => {
        const leftTime = Date.parse(left.scheduledAt);
        const rightTime = Date.parse(right.scheduledAt);
        const leftValue = Number.isNaN(leftTime) ? Number.POSITIVE_INFINITY : leftTime;
        const rightValue = Number.isNaN(rightTime) ? Number.POSITIVE_INFINITY : rightTime;

        if (leftValue !== rightValue) {
            return leftValue - rightValue;
        }

        return left.id - right.id;
    });
}

function insertInterviewSorted(items: Interview[], interview: Interview): Interview[] {
    return sortInterviewsBySchedule([...items, interview]);
}

export default function ApplicationInterviewsPanel({
    token,
    applicationId,
    onCountChange,
}: ApplicationInterviewsPanelProps) {
    const { logout } = useAuth();
    const formId = useId();
    const [interviews, setInterviews] = useState<Interview[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);

    const [isComposerOpen, setIsComposerOpen] = useState(false);
    const [draft, setDraft] = useState<InterviewDraft>(createEmptyDraft);
    const [fieldErrors, setFieldErrors] = useState<InterviewFieldErrors>({});
    const [createError, setCreateError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const [editingInterviewId, setEditingInterviewId] = useState<number | null>(null);
    const [editDraft, setEditDraft] = useState<InterviewDraft>(createEmptyDraft);
    const [editFieldErrors, setEditFieldErrors] = useState<InterviewFieldErrors>({});
    const [editError, setEditError] = useState<string | null>(null);
    const [savingInterviewId, setSavingInterviewId] = useState<number | null>(null);

    const [deleteCandidate, setDeleteCandidate] = useState<Interview | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deletingInterviewId, setDeletingInterviewId] = useState<number | null>(null);

    const isMountedRef = useRef(true);
    const interviewsRef = useRef<Interview[]>([]);
    const mutationLockRef = useRef(false);
    const typeInputRef = useRef<HTMLSelectElement | null>(null);
    const scheduledAtInputRef = useRef<HTMLInputElement | null>(null);
    const locationInputRef = useRef<HTMLInputElement | null>(null);
    const meetingUrlInputRef = useRef<HTMLInputElement | null>(null);
    const notesInputRef = useRef<HTMLTextAreaElement | null>(null);
    const editTypeInputRef = useRef<HTMLSelectElement | null>(null);
    const editScheduledAtInputRef = useRef<HTMLInputElement | null>(null);
    const editLocationInputRef = useRef<HTMLInputElement | null>(null);
    const editMeetingUrlInputRef = useRef<HTMLInputElement | null>(null);
    const editNotesInputRef = useRef<HTMLTextAreaElement | null>(null);
    const createErrorRef = useRef<HTMLDivElement | null>(null);
    const editErrorRef = useRef<HTMLDivElement | null>(null);
    const addButtonRef = useRef<HTMLButtonElement | null>(null);
    const editButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
    const deleteButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
    const wasComposerOpenRef = useRef(false);
    const pendingEditFocusIdRef = useRef<number | null>(null);
    const pendingDeleteFocusIdRef = useRef<number | null | "add">(null);
    const wasDeleteDialogOpenRef = useRef(false);

    useEffect(() => {
        isMountedRef.current = true;

        return () => {
            isMountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        interviewsRef.current = interviews;
    }, [interviews]);

    useEffect(() => {
        if (isComposerOpen) {
            typeInputRef.current?.focus();
        } else if (wasComposerOpenRef.current) {
            addButtonRef.current?.focus();
        }

        wasComposerOpenRef.current = isComposerOpen;
    }, [isComposerOpen]);

    useEffect(() => {
        if (editingInterviewId !== null) {
            editTypeInputRef.current?.focus();
        }
    }, [editingInterviewId]);

    useEffect(() => {
        const pendingId = pendingEditFocusIdRef.current;
        if (pendingId === null) {
            return;
        }
        if (editingInterviewId !== null) {
            return;
        }
        const button = editButtonRefs.current[pendingId];
        if (button) {
            button.focus();
        } else {
            addButtonRef.current?.focus();
        }
        pendingEditFocusIdRef.current = null;
    }, [editingInterviewId, interviews]);

    useEffect(() => {
        const isDialogOpen = deleteCandidate !== null;
        if (isDialogOpen) {
            wasDeleteDialogOpenRef.current = true;
            return;
        }
        if (!wasDeleteDialogOpenRef.current) {
            return;
        }
        wasDeleteDialogOpenRef.current = false;

        const pendingTarget = pendingDeleteFocusIdRef.current;
        if (pendingTarget === null) {
            return;
        }
        pendingDeleteFocusIdRef.current = null;

        if (pendingTarget === "add") {
            addButtonRef.current?.focus();
            return;
        }

        const button = deleteButtonRefs.current[pendingTarget];
        if (button) {
            button.focus();
            return;
        }

        addButtonRef.current?.focus();
    }, [deleteCandidate, interviews]);

    useEffect(() => {
        let isActive = true;

        async function loadInterviews() {
            if (!token) {
                if (isActive) {
                    setInterviews([]);
                    setLoadError("Your session is unavailable. Please log in again.");
                    setIsLoading(false);
                    onCountChange(null);
                }
                return;
            }

            setIsLoading(true);
            setLoadError(null);

            try {
                const response = await getInterviews(token, applicationId);

                if (!isActive) {
                    return;
                }

                const nextInterviews = sortInterviewsBySchedule(response.interviews);
                interviewsRef.current = nextInterviews;
                setInterviews(nextInterviews);
                onCountChange(nextInterviews.length);
            } catch (error) {
                if (!isActive) {
                    return;
                }

                if (error instanceof ApiError && error.status === 401) {
                    onCountChange(null);
                    logout();
                    return;
                }

                setInterviews([]);
                interviewsRef.current = [];
                setLoadError(
                    getErrorMessage(error, "Interview records could not be loaded."),
                );
                onCountChange(null);
            } finally {
                if (isActive) {
                    setIsLoading(false);
                }
            }
        }

        void loadInterviews();

        return () => {
            isActive = false;
        };
    }, [applicationId, logout, onCountChange, refreshKey, token]);

    function handleRetry() {
        setRefreshKey((current) => current + 1);
    }

    function openComposer() {
        if (
            mutationLockRef.current ||
            isCreating ||
            savingInterviewId !== null ||
            deletingInterviewId !== null
        ) {
            return;
        }
        if (editingInterviewId !== null || deleteCandidate !== null) {
            return;
        }
        setSuccessMessage(null);
        setCreateError(null);
        setFieldErrors({});
        setIsComposerOpen(true);
    }

    function startEdit(interview: Interview): void {
        if (
            mutationLockRef.current ||
            isCreating ||
            savingInterviewId !== null ||
            deletingInterviewId !== null
        ) {
            return;
        }
        if (deleteCandidate !== null) {
            return;
        }
        if (isComposerOpen) {
            setIsComposerOpen(false);
            setCreateError(null);
            setFieldErrors({});
        }
        setSuccessMessage(null);
        setEditError(null);
        setEditFieldErrors({});
        setEditingInterviewId(interview.id);
        setEditDraft(createDraftFromInterview(interview));
    }

    function cancelEdit(interviewId: number): void {
        if (savingInterviewId === interviewId) {
            return;
        }
        pendingEditFocusIdRef.current = interviewId;
        setEditingInterviewId((current) => (current === interviewId ? null : current));
        setEditDraft(createEmptyDraft());
        setEditFieldErrors({});
        setEditError(null);
    }

    function handleOpenDelete(interview: Interview): void {
        if (
            mutationLockRef.current ||
            isCreating ||
            savingInterviewId !== null ||
            deletingInterviewId !== null ||
            isComposerOpen ||
            editingInterviewId !== null
        ) {
            return;
        }

        setSuccessMessage(null);
        setDeleteCandidate(interview);
        setDeleteError(null);
    }

    function handleCloseDeleteDialog(): void {
        if (deletingInterviewId !== null) {
            return;
        }
        const id = deleteCandidate?.id ?? null;
        setDeleteCandidate(null);
        setDeleteError(null);
        if (id !== null) {
            pendingDeleteFocusIdRef.current = id;
        }
    }

    function updateEditDraftField(field: InterviewDraftField, value: string) {
        setEditDraft((current) => ({ ...current, [field]: value }));
        setEditFieldErrors((current) => {
            if (!current[field]) {
                return current;
            }
            const next = { ...current };
            delete next[field];
            return next;
        });
        setEditError(null);
        setSuccessMessage(null);
    }

    function closeComposer(options?: { preserveDraft?: boolean }) {
        if (isCreating) {
            return;
        }

        setIsComposerOpen(false);
        setCreateError(null);
        setFieldErrors({});
        if (!options?.preserveDraft) {
            setDraft(createEmptyDraft());
        }
    }

    function updateDraftField(field: InterviewDraftField, value: string) {
        setDraft((current) => ({ ...current, [field]: value }));
        setFieldErrors((current) => {
            if (!current[field]) {
                return current;
            }

            const next = { ...current };
            delete next[field];
            return next;
        });
        setCreateError(null);
        setSuccessMessage(null);
    }

    function validateDraft(value: InterviewDraft): {
        errors: InterviewFieldErrors;
        scheduledAtUtc: string | null;
        meetingUrl: string | null;
        location: string | null;
    } {
        const errors: InterviewFieldErrors = {};

        if (!value.type) {
            errors.type = "Interview type is required.";
        } else if (!isInterviewType(value.type)) {
            errors.type = "Select a valid interview type.";
        }

        if (!value.scheduledAt.trim()) {
            errors.scheduledAt = "Scheduled date and time is required.";
        } else if (!toUtcIsoFromDateTimeLocal(value.scheduledAt)) {
            errors.scheduledAt =
                "Enter a valid date and time. Check the day and time for your local timezone (including daylight-saving changes).";
        }

        const location = normalizeLocation(value.location);
        if (location && location.length > INTERVIEW_LOCATION_MAX_LENGTH) {
            errors.location = `Location must not exceed ${INTERVIEW_LOCATION_MAX_LENGTH} characters.`;
        }

        const meetingUrlResult = validateMeetingUrl(value.meetingUrl);
        if (meetingUrlResult.error) {
            errors.meetingUrl = meetingUrlResult.error;
        }

        if (value.notes.length > INTERVIEW_NOTES_MAX_LENGTH) {
            errors.notes = `Interview notes must not exceed ${INTERVIEW_NOTES_MAX_LENGTH} characters.`;
        }

        return {
            errors,
            scheduledAtUtc: toUtcIsoFromDateTimeLocal(value.scheduledAt),
            meetingUrl: meetingUrlResult.value,
            location,
        };
    }

    async function handleCreateInterview(): Promise<void> {
        if (mutationLockRef.current) {
            return;
        }
        if (editingInterviewId !== null) {
            setCreateError("Finish or cancel the interview edit before adding a new interview.");
            return;
        }

        const validation = validateDraft(draft);
        if (Object.keys(validation.errors).length > 0) {
            setFieldErrors(validation.errors);
            setCreateError("Please fix the highlighted fields and try again.");
            window.requestAnimationFrame(() => {
                if (validation.errors.type) {
                    typeInputRef.current?.focus();
                    return;
                }
                if (validation.errors.scheduledAt) {
                    scheduledAtInputRef.current?.focus();
                    return;
                }
                if (validation.errors.location) {
                    locationInputRef.current?.focus();
                    return;
                }
                if (validation.errors.meetingUrl) {
                    meetingUrlInputRef.current?.focus();
                    return;
                }
                if (validation.errors.notes) {
                    notesInputRef.current?.focus();
                }
            });
            return;
        }

        if (!token) {
            setCreateError("Your session is unavailable. Please log in again.");
            return;
        }

        if (!isInterviewType(draft.type) || !validation.scheduledAtUtc) {
            setCreateError("Please review the interview details and try again.");
            return;
        }

        mutationLockRef.current = true;
        setIsCreating(true);
        setCreateError(null);
        setSuccessMessage(null);

        try {
            const response = await createInterview(token, applicationId, {
                type: draft.type,
                scheduledAt: validation.scheduledAtUtc,
                location: validation.location,
                meetingUrl: validation.meetingUrl,
                notes: draft.notes === "" ? null : draft.notes,
            });

            if (!isMountedRef.current) {
                return;
            }

            const nextInterviews = insertInterviewSorted(
                interviewsRef.current,
                response.interview,
            );
            interviewsRef.current = nextInterviews;
            setInterviews(nextInterviews);
            onCountChange(nextInterviews.length);
            setDraft(createEmptyDraft());
            setFieldErrors({});
            setCreateError(null);
            setIsComposerOpen(false);
            setSuccessMessage("Interview added.");

        } catch (error) {
            if (!isMountedRef.current) {
                return;
            }

            if (error instanceof ApiError && error.status === 401) {
                logout();
                return;
            }

            setCreateError(
                getErrorMessage(error, "Unable to add interview. Please try again."),
            );
            requestAnimationFrame(() => {
                createErrorRef.current?.focus();
            });
        } finally {
            mutationLockRef.current = false;
            if (isMountedRef.current) {
                setIsCreating(false);
            }
        }
    }

    async function handleSaveEdit(interviewId: number): Promise<void> {
        if (mutationLockRef.current) {
            return;
        }

        const validation = validateDraft(editDraft);
        if (Object.keys(validation.errors).length > 0) {
            setEditFieldErrors(validation.errors);
            setEditError("Please fix the highlighted fields and try again.");
            window.requestAnimationFrame(() => {
                if (validation.errors.type) {
                    editTypeInputRef.current?.focus();
                    return;
                }
                if (validation.errors.scheduledAt) {
                    editScheduledAtInputRef.current?.focus();
                    return;
                }
                if (validation.errors.location) {
                    editLocationInputRef.current?.focus();
                    return;
                }
                if (validation.errors.meetingUrl) {
                    editMeetingUrlInputRef.current?.focus();
                    return;
                }
                if (validation.errors.notes) {
                    editNotesInputRef.current?.focus();
                }
            });
            return;
        }

        if (!token) {
            setEditError("Your session is unavailable. Please log in again.");
            return;
        }

        if (!isInterviewType(editDraft.type) || !validation.scheduledAtUtc) {
            setEditError("Please review the interview details and try again.");
            return;
        }

        mutationLockRef.current = true;
        setSavingInterviewId(interviewId);
        setEditError(null);
        setSuccessMessage(null);

        try {
            const response = await updateInterview(token, applicationId, interviewId, {
                type: editDraft.type,
                scheduledAt: validation.scheduledAtUtc,
                location: validation.location,
                meetingUrl: validation.meetingUrl,
                notes: editDraft.notes === "" ? null : editDraft.notes,
            });

            if (!isMountedRef.current) {
                return;
            }

            const nextInterviews = sortInterviewsBySchedule(
                interviewsRef.current.map((interview) =>
                    interview.id === interviewId ? response.interview : interview,
                ),
            );
            interviewsRef.current = nextInterviews;
            setInterviews(nextInterviews);
            setEditingInterviewId(null);
            setEditDraft(createEmptyDraft());
            setEditFieldErrors({});
            setEditError(null);
            setSuccessMessage("Interview updated.");
            pendingEditFocusIdRef.current = interviewId;
        } catch (error) {
            if (!isMountedRef.current) {
                return;
            }

            if (error instanceof ApiError && error.status === 401) {
                logout();
                return;
            }

            setEditError(
                getErrorMessage(error, "Unable to update interview. Please try again."),
            );
            requestAnimationFrame(() => {
                editErrorRef.current?.focus();
            });
        } finally {
            mutationLockRef.current = false;
            if (isMountedRef.current) {
                setSavingInterviewId(null);
            }
        }
    }

    async function handleConfirmDelete(): Promise<void> {
        if (!deleteCandidate || mutationLockRef.current) {
            return;
        }

        if (!token) {
            setDeleteError("Your session is unavailable. Please log in again.");
            return;
        }

        const interviewId = deleteCandidate.id;
        const currentInterviews = interviewsRef.current;
        const deletedIndex = currentInterviews.findIndex((interview) => interview.id === interviewId);
        const fallbackInterviews = currentInterviews.filter((interview) => interview.id !== interviewId);
        const fallbackFocusTarget: number | "add" =
            fallbackInterviews[deletedIndex]?.id ??
            fallbackInterviews[deletedIndex - 1]?.id ??
            "add";

        mutationLockRef.current = true;
        setDeletingInterviewId(interviewId);
        setDeleteError(null);
        setSuccessMessage(null);

        try {
            await deleteInterview(token, applicationId, interviewId);

            if (!isMountedRef.current) {
                return;
            }

            const nextInterviews = interviewsRef.current.filter((interview) => interview.id !== interviewId);
            interviewsRef.current = nextInterviews;
            setInterviews(nextInterviews);
            onCountChange(nextInterviews.length);

            if (editingInterviewId === interviewId) {
                setEditingInterviewId(null);
                setEditDraft(createEmptyDraft());
                setEditFieldErrors({});
                setEditError(null);
            }

            pendingDeleteFocusIdRef.current = fallbackFocusTarget;
            setDeleteCandidate(null);
            setDeleteError(null);
            setSuccessMessage("Interview deleted.");
        } catch (error) {
            if (!isMountedRef.current) {
                return;
            }

            if (error instanceof ApiError && error.status === 401) {
                logout();
                return;
            }

            setDeleteError(
                getErrorMessage(error, "Unable to delete interview. Please try again."),
            );
        } finally {
            mutationLockRef.current = false;
            if (isMountedRef.current) {
                setDeletingInterviewId(null);
            }
        }
    }

    const notesCounterId = `${formId}-notes-counter`;
    const createErrorId = `${formId}-create-error`;
    const typeErrorId = `${formId}-type-error`;
    const scheduledAtErrorId = `${formId}-scheduled-at-error`;
    const locationErrorId = `${formId}-location-error`;
    const meetingUrlErrorId = `${formId}-meeting-url-error`;
    const notesErrorId = `${formId}-notes-error`;

    const editFormId = `${formId}-edit`;
    const editTypeErrorId = `${editFormId}-type-error`;
    const editScheduledAtErrorId = `${editFormId}-scheduled-at-error`;
    const editLocationErrorId = `${editFormId}-location-error`;
    const editMeetingUrlErrorId = `${editFormId}-meeting-url-error`;
    const editNotesErrorId = `${editFormId}-notes-error`;
    const editNotesCounterId = `${editFormId}-notes-counter`;
    const editErrorId = `${editFormId}-error`;

    const isAnyMutationPending =
        isCreating || savingInterviewId !== null || deletingInterviewId !== null;

    return (
        <div className="application-interviews-panel">
            <section className="application-interviews-composer" aria-labelledby={`${formId}-composer-title`}>
                <div className="application-interviews-composer-header">
                    <div className="application-interviews-composer-heading">
                        <span className="application-interviews-composer-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="5" width="18" height="16" rx="2" />
                                <path d="M16 3v4M8 3v4M3 10h18" />
                            </svg>
                        </span>
                        <div className="application-interviews-composer-copy">
                            <h3 id={`${formId}-composer-title`} className="application-interviews-composer-title">
                                Add interview
                            </h3>
                            <p className="application-interviews-composer-hint">
                                Track upcoming and completed interview rounds for this application.
                            </p>
                        </div>
                    </div>
                    {!isComposerOpen ? (
                        <button
                            ref={addButtonRef}
                            type="button"
                            className="application-interviews-button application-interviews-button-primary application-interviews-add-button"
                            onClick={openComposer}
                            disabled={isLoading || Boolean(loadError) || isAnyMutationPending || editingInterviewId !== null || deleteCandidate !== null}
                        >
                            <span className="application-interviews-add-button-icon" aria-hidden="true">
                                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                    <path d="M12 5v14M5 12h14" />
                                </svg>
                            </span>
                            <span>Add interview</span>
                        </button>
                    ) : null}
                </div>

                {successMessage ? (
                    <p className="application-interviews-status application-interviews-status-success" role="status" aria-live="polite">
                        {successMessage}
                    </p>
                ) : null}

                {isComposerOpen ? (
                    <form
                        className="application-interviews-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            void handleCreateInterview();
                        }}
                        noValidate
                    >
                        <div className="application-interviews-form-grid">
                            <div className="application-interviews-field">
                                <label className="application-interviews-label" htmlFor={`${formId}-type`}>
                                    Interview type <span className="application-interviews-required">*</span>
                                </label>
                                <select
                                    ref={typeInputRef}
                                    id={`${formId}-type`}
                                    className="application-interviews-input"
                                    value={draft.type}
                                    onChange={(event) => updateDraftField("type", event.target.value)}
                                    disabled={isCreating}
                                    aria-invalid={fieldErrors.type ? true : undefined}
                                    aria-describedby={fieldErrors.type ? typeErrorId : undefined}
                                    required
                                >
                                    <option value="">Select interview type</option>
                                    {interviewTypeOptions.map((option) => (
                                        <option key={option.value} value={option.value}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                                {fieldErrors.type ? (
                                    <p id={typeErrorId} className="application-interviews-field-error" role="alert">
                                        {fieldErrors.type}
                                    </p>
                                ) : null}
                            </div>

                            <div className="application-interviews-field">
                                <label className="application-interviews-label" htmlFor={`${formId}-scheduled-at`}>
                                    Scheduled date and time <span className="application-interviews-required">*</span>
                                </label>
                                <input
                                    ref={scheduledAtInputRef}
                                    id={`${formId}-scheduled-at`}
                                    className="application-interviews-input"
                                    type="datetime-local"
                                    value={draft.scheduledAt}
                                    onChange={(event) => updateDraftField("scheduledAt", event.target.value)}
                                    disabled={isCreating}
                                    aria-invalid={fieldErrors.scheduledAt ? true : undefined}
                                    aria-describedby={fieldErrors.scheduledAt ? scheduledAtErrorId : undefined}
                                    required
                                />
                                <p className="application-interviews-field-hint">Uses your local timezone; it will be saved as a UTC timestamp.</p>
                                {fieldErrors.scheduledAt ? (
                                    <p id={scheduledAtErrorId} className="application-interviews-field-error" role="alert">
                                        {fieldErrors.scheduledAt}
                                    </p>
                                ) : null}
                            </div>

                            <div className="application-interviews-field">
                                <label className="application-interviews-label" htmlFor={`${formId}-location`}>
                                    Location <span className="application-interviews-optional">(optional)</span>
                                </label>
                                <input
                                    ref={locationInputRef}
                                    id={`${formId}-location`}
                                    className="application-interviews-input"
                                    type="text"
                                    value={draft.location}
                                    onChange={(event) => updateDraftField("location", event.target.value)}
                                    disabled={isCreating}
                                    aria-invalid={fieldErrors.location ? true : undefined}
                                    aria-describedby={fieldErrors.location ? locationErrorId : undefined}
                                    placeholder="Office, phone, video call, etc."
                                />
                                {fieldErrors.location ? (
                                    <p id={locationErrorId} className="application-interviews-field-error" role="alert">
                                        {fieldErrors.location}
                                    </p>
                                ) : null}
                            </div>

                            <div className="application-interviews-field">
                                <label className="application-interviews-label" htmlFor={`${formId}-meeting-url`}>
                                    Meeting URL <span className="application-interviews-optional">(optional)</span>
                                </label>
                                <input
                                    ref={meetingUrlInputRef}
                                    id={`${formId}-meeting-url`}
                                    className="application-interviews-input"
                                    type="url"
                                    value={draft.meetingUrl}
                                    onChange={(event) => updateDraftField("meetingUrl", event.target.value)}
                                    disabled={isCreating}
                                    aria-invalid={fieldErrors.meetingUrl ? true : undefined}
                                    aria-describedby={fieldErrors.meetingUrl ? meetingUrlErrorId : undefined}
                                    placeholder="https://..."
                                    inputMode="url"
                                />
                                {fieldErrors.meetingUrl ? (
                                    <p id={meetingUrlErrorId} className="application-interviews-field-error" role="alert">
                                        {fieldErrors.meetingUrl}
                                    </p>
                                ) : null}
                            </div>
                        </div>

                        <div className="application-interviews-field">
                            <label className="application-interviews-label" htmlFor={`${formId}-notes`}>
                                Notes <span className="application-interviews-optional">(optional)</span>
                            </label>
                            <textarea
                                ref={notesInputRef}
                                id={`${formId}-notes`}
                                className="application-interviews-textarea"
                                value={draft.notes}
                                onChange={(event) => updateDraftField("notes", event.target.value)}
                                disabled={isCreating}
                                rows={4}
                                aria-invalid={fieldErrors.notes ? true : undefined}
                                aria-describedby={fieldErrors.notes ? `${notesCounterId} ${notesErrorId}` : notesCounterId}
                                placeholder="Interviewer names, agenda, prep notes, or follow-up details."
                            />
                            <div className="application-interviews-form-footer">
                                <p
                                    id={notesCounterId}
                                    className={`application-interviews-counter${
                                        draft.notes.length > INTERVIEW_NOTES_MAX_LENGTH
                                            ? " application-interviews-counter-error"
                                            : ""
                                    }`}
                                    aria-live="polite"
                                >
                                    {draft.notes.length} / {INTERVIEW_NOTES_MAX_LENGTH}
                                </p>
                            </div>
                            {fieldErrors.notes ? (
                                <p id={notesErrorId} className="application-interviews-field-error" role="alert">
                                    {fieldErrors.notes}
                                </p>
                            ) : null}
                        </div>

                        {createError ? (
                            <div
                                ref={createErrorRef}
                                id={createErrorId}
                                className="application-interviews-alert application-interviews-alert-error"
                                role="alert"
                                tabIndex={-1}
                            >
                                <p className="application-interviews-alert-message">{createError}</p>
                            </div>
                        ) : null}

                        <div className="application-interviews-form-actions">
                            <p className="application-interviews-form-status" role="status" aria-live="polite">
                                {isCreating ? "Adding interview..." : ""}
                            </p>
                            <div className="application-interviews-form-buttons">
                                <button
                                    type="button"
                                    className="application-interviews-button application-interviews-button-secondary"
                                    onClick={() => closeComposer()}
                                    disabled={isCreating}
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    className="application-interviews-button application-interviews-button-primary"
                                    disabled={isCreating}
                                    aria-describedby={createError ? createErrorId : undefined}
                                >
                                    {isCreating ? "Adding..." : "Add interview"}
                                </button>
                            </div>
                        </div>
                    </form>
                ) : null}
            </section>

            <section className="application-interviews-section" aria-labelledby="application-interviews-heading">
                <div className="application-interviews-section-header">
                    <div>
                        <h3 id="application-interviews-heading" className="application-interviews-section-title">
                            Saved interviews
                        </h3>
                        <p className="application-interviews-section-hint">
                            Interview schedule and details for this application.
                        </p>
                    </div>
                </div>

                {isLoading ? (
                    <p className="application-interviews-status" role="status" aria-live="polite">
                        Loading interviews...
                    </p>
                ) : null}

                {!isLoading && loadError ? (
                    <div className="application-interviews-alert application-interviews-alert-error" role="alert">
                        <p className="application-interviews-alert-message">{loadError}</p>
                        <button
                            type="button"
                            className="application-interviews-button application-interviews-button-secondary"
                            onClick={handleRetry}
                        >
                            Try again
                        </button>
                    </div>
                ) : null}

                {!isLoading && !loadError && interviews.length === 0 ? (
                    <div className="application-interviews-empty" aria-label="No interviews saved">
                        <div className="application-interviews-empty-icon" aria-hidden="true">
                            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                                <rect x="3" y="5" width="18" height="16" rx="2" />
                                <path d="M16 3v4M8 3v4M3 10h18" />
                                <path d="M9 14h2v2H9z" fill="currentColor" stroke="none" opacity="0.25" />
                            </svg>
                        </div>
                        <p className="application-interviews-empty-title">No interviews yet</p>
                        <p className="application-interviews-empty-copy">
                            Interviews you add for this application will appear here.
                        </p>
                    </div>
                ) : null}

                {!isLoading && !loadError && interviews.length > 0 ? (
                    <ul className="application-interviews-list" aria-label="Saved interviews">
                        {interviews.map((interview) => {
                            const isEditing = editingInterviewId === interview.id;
                            const isSaving = savingInterviewId === interview.id;
                            const scheduledAtLabel =
                                formatInterviewDateTime(interview.scheduledAt) ??
                                "Unknown date/time";
                            const location = getDisplayText(interview.location);
                            const meetingHref = getSafeMeetingHref(interview.meetingUrl);
                            const meetingLabel = getDisplayText(interview.meetingUrl);
                            const notes = interview.notes?.trim() ? interview.notes : null;
                            const editDateLabel = formatInterviewDateTime(interview.scheduledAt) ?? "this interview";

                            return (
                                <li key={interview.id} className="application-interviews-item">
                                    <article className={`application-interviews-card${isEditing ? " application-interviews-card-editing" : ""}`}>
                                        <div className="application-interviews-card-header">
                                            <p className="application-interviews-type">
                                                <span className="application-interviews-type-badge">
                                                    {getInterviewTypeLabel(interview.type)}
                                                </span>
                                            </p>
                                            {!isEditing ? (
                                                <div className="application-interviews-card-actions">
                                                    <button
                                                        ref={(node) => {
                                                            editButtonRefs.current[interview.id] = node;
                                                        }}
                                                        type="button"
                                                        className="application-interviews-button application-interviews-button-secondary application-interviews-card-action"
                                                        onClick={() => startEdit(interview)}
                                                        disabled={isAnyMutationPending || isComposerOpen || deleteCandidate !== null}
                                                        aria-label={`Edit ${getInterviewTypeLabel(interview.type)} interview on ${editDateLabel}`}
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        ref={(node) => {
                                                            deleteButtonRefs.current[interview.id] = node;
                                                        }}
                                                        type="button"
                                                        className="application-interviews-button application-interviews-button-danger application-interviews-card-action"
                                                        onClick={() => handleOpenDelete(interview)}
                                                        disabled={isAnyMutationPending || isComposerOpen || deleteCandidate !== null}
                                                        aria-label={`Delete ${getInterviewTypeLabel(interview.type)} interview on ${editDateLabel}`}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            ) : null}
                                        </div>

                                        {isEditing ? (
                                            <form
                                                className="application-interviews-form application-interviews-edit-form"
                                                onSubmit={(event) => {
                                                    event.preventDefault();
                                                    void handleSaveEdit(interview.id);
                                                }}
                                                noValidate
                                            >
                                                <div className="application-interviews-form-grid">
                                                    <div className="application-interviews-field">
                                                        <label className="application-interviews-label" htmlFor={`${editFormId}-${interview.id}-type`}>
                                                            Interview type <span className="application-interviews-required">*</span>
                                                        </label>
                                                        <select
                                                            ref={editTypeInputRef}
                                                            id={`${editFormId}-${interview.id}-type`}
                                                            className="application-interviews-input"
                                                            value={editDraft.type}
                                                            onChange={(event) => updateEditDraftField("type", event.target.value)}
                                                            disabled={isSaving}
                                                            aria-invalid={editFieldErrors.type ? true : undefined}
                                                            aria-describedby={editFieldErrors.type ? editTypeErrorId : undefined}
                                                            required
                                                        >
                                                            <option value="">Select interview type</option>
                                                            {interviewTypeOptions.map((option) => (
                                                                <option key={option.value} value={option.value}>
                                                                    {option.label}
                                                                </option>
                                                            ))}
                                                        </select>
                                                        {editFieldErrors.type ? (
                                                            <p id={editTypeErrorId} className="application-interviews-field-error" role="alert">
                                                                {editFieldErrors.type}
                                                            </p>
                                                        ) : null}
                                                    </div>

                                                    <div className="application-interviews-field">
                                                        <label className="application-interviews-label" htmlFor={`${editFormId}-${interview.id}-scheduled-at`}>
                                                            Scheduled date and time <span className="application-interviews-required">*</span>
                                                        </label>
                                                        <input
                                                            ref={editScheduledAtInputRef}
                                                            id={`${editFormId}-${interview.id}-scheduled-at`}
                                                            className="application-interviews-input"
                                                            type="datetime-local"
                                                            value={editDraft.scheduledAt}
                                                            onChange={(event) => updateEditDraftField("scheduledAt", event.target.value)}
                                                            disabled={isSaving}
                                                            aria-invalid={editFieldErrors.scheduledAt ? true : undefined}
                                                            aria-describedby={editFieldErrors.scheduledAt ? editScheduledAtErrorId : undefined}
                                                            required
                                                        />
                                                        <p className="application-interviews-field-hint">Uses your local timezone; it will be saved as a UTC timestamp.</p>
                                                        {editFieldErrors.scheduledAt ? (
                                                            <p id={editScheduledAtErrorId} className="application-interviews-field-error" role="alert">
                                                                {editFieldErrors.scheduledAt}
                                                            </p>
                                                        ) : null}
                                                    </div>

                                                    <div className="application-interviews-field">
                                                        <label className="application-interviews-label" htmlFor={`${editFormId}-${interview.id}-location`}>
                                                            Location <span className="application-interviews-optional">(optional)</span>
                                                        </label>
                                                        <input
                                                            ref={editLocationInputRef}
                                                            id={`${editFormId}-${interview.id}-location`}
                                                            className="application-interviews-input"
                                                            type="text"
                                                            value={editDraft.location}
                                                            onChange={(event) => updateEditDraftField("location", event.target.value)}
                                                            disabled={isSaving}
                                                            aria-invalid={editFieldErrors.location ? true : undefined}
                                                            aria-describedby={editFieldErrors.location ? editLocationErrorId : undefined}
                                                            placeholder="Office, phone, video call, etc."
                                                        />
                                                        {editFieldErrors.location ? (
                                                            <p id={editLocationErrorId} className="application-interviews-field-error" role="alert">
                                                                {editFieldErrors.location}
                                                            </p>
                                                        ) : null}
                                                    </div>

                                                    <div className="application-interviews-field">
                                                        <label className="application-interviews-label" htmlFor={`${editFormId}-${interview.id}-meeting-url`}>
                                                            Meeting URL <span className="application-interviews-optional">(optional)</span>
                                                        </label>
                                                        <input
                                                            ref={editMeetingUrlInputRef}
                                                            id={`${editFormId}-${interview.id}-meeting-url`}
                                                            className="application-interviews-input"
                                                            type="url"
                                                            value={editDraft.meetingUrl}
                                                            onChange={(event) => updateEditDraftField("meetingUrl", event.target.value)}
                                                            disabled={isSaving}
                                                            aria-invalid={editFieldErrors.meetingUrl ? true : undefined}
                                                            aria-describedby={editFieldErrors.meetingUrl ? editMeetingUrlErrorId : undefined}
                                                            placeholder="https://..."
                                                            inputMode="url"
                                                        />
                                                        {editFieldErrors.meetingUrl ? (
                                                            <p id={editMeetingUrlErrorId} className="application-interviews-field-error" role="alert">
                                                                {editFieldErrors.meetingUrl}
                                                            </p>
                                                        ) : null}
                                                    </div>
                                                </div>

                                                <div className="application-interviews-field">
                                                    <label className="application-interviews-label" htmlFor={`${editFormId}-${interview.id}-notes`}>
                                                        Notes <span className="application-interviews-optional">(optional)</span>
                                                    </label>
                                                    <textarea
                                                        ref={editNotesInputRef}
                                                        id={`${editFormId}-${interview.id}-notes`}
                                                        className="application-interviews-textarea"
                                                        value={editDraft.notes}
                                                        onChange={(event) => updateEditDraftField("notes", event.target.value)}
                                                        disabled={isSaving}
                                                        rows={4}
                                                        aria-invalid={editFieldErrors.notes ? true : undefined}
                                                        aria-describedby={editFieldErrors.notes ? `${editNotesCounterId} ${editNotesErrorId}` : editNotesCounterId}
                                                        placeholder="Interviewer names, agenda, prep notes, or follow-up details."
                                                    />
                                                    <div className="application-interviews-form-footer">
                                                        <p
                                                            id={editNotesCounterId}
                                                            className={`application-interviews-counter${
                                                                editDraft.notes.length > INTERVIEW_NOTES_MAX_LENGTH
                                                                    ? " application-interviews-counter-error"
                                                                    : ""
                                                            }`}
                                                            aria-live="polite"
                                                        >
                                                            {editDraft.notes.length} / {INTERVIEW_NOTES_MAX_LENGTH}
                                                        </p>
                                                    </div>
                                                    {editFieldErrors.notes ? (
                                                        <p id={editNotesErrorId} className="application-interviews-field-error" role="alert">
                                                            {editFieldErrors.notes}
                                                        </p>
                                                    ) : null}
                                                </div>

                                                {editError ? (
                                                    <div
                                                        ref={editErrorRef}
                                                        id={editErrorId}
                                                        className="application-interviews-alert application-interviews-alert-error"
                                                        role="alert"
                                                        tabIndex={-1}
                                                    >
                                                        <p className="application-interviews-alert-message">{editError}</p>
                                                    </div>
                                                ) : null}

                                                <div className="application-interviews-form-actions">
                                                    <p className="application-interviews-form-status" role="status" aria-live="polite">
                                                        {isSaving ? "Saving interview..." : ""}
                                                    </p>
                                                    <div className="application-interviews-form-buttons">
                                                        <button
                                                            type="button"
                                                            className="application-interviews-button application-interviews-button-secondary"
                                                            onClick={() => cancelEdit(interview.id)}
                                                            disabled={isSaving}
                                                        >
                                                            Cancel
                                                        </button>
                                                        <button
                                                            type="submit"
                                                            className="application-interviews-button application-interviews-button-primary"
                                                            disabled={isSaving}
                                                            aria-describedby={editError ? editErrorId : undefined}
                                                        >
                                                            {isSaving ? "Saving..." : "Save changes"}
                                                        </button>
                                                    </div>
                                                </div>
                                            </form>
                                        ) : (
                                            <>
                                                <dl className="application-interviews-details">
                                                    <div className="application-interviews-detail">
                                                        <dt className="application-interviews-detail-label">Scheduled</dt>
                                                        <dd className="application-interviews-detail-value application-interviews-schedule">
                                                            {scheduledAtLabel}
                                                        </dd>
                                                    </div>

                                                    <div className="application-interviews-detail">
                                                        <dt className="application-interviews-detail-label">Location</dt>
                                                        <dd className="application-interviews-detail-value">{location ?? "—"}</dd>
                                                    </div>

                                                    <div className="application-interviews-detail">
                                                        <dt className="application-interviews-detail-label">Meeting link</dt>
                                                        <dd className="application-interviews-detail-value">
                                                            {meetingHref ? (
                                                                <a
                                                                    className="application-interviews-link"
                                                                    href={meetingHref}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                >
                                                                    {meetingLabel ?? meetingHref}
                                                                </a>
                                                            ) : (
                                                                meetingLabel ?? "—"
                                                            )}
                                                        </dd>
                                                    </div>
                                                </dl>

                                                {notes ? (
                                                    <div className="application-interviews-notes">
                                                        <p className="application-interviews-notes-label">Notes</p>
                                                        <p className="application-interviews-notes-content">{notes}</p>
                                                    </div>
                                                ) : null}
                                            </>
                                        )}
                                    </article>
                                </li>
                            );
                        })}
                    </ul>
                ) : null}
            </section>

            <DeleteInterviewDialog
                isOpen={deleteCandidate !== null}
                interviewTypeLabel={
                    deleteCandidate ? getInterviewTypeLabel(deleteCandidate.type) : null
                }
                scheduledAtLabel={
                    deleteCandidate
                        ? formatInterviewDateTime(deleteCandidate.scheduledAt) ?? "Unknown date/time"
                        : null
                }
                onCancel={handleCloseDeleteDialog}
                onConfirm={() => {
                    void handleConfirmDelete();
                }}
                isDeleting={deletingInterviewId !== null}
                error={deleteError}
            />
        </div>
    );
}
