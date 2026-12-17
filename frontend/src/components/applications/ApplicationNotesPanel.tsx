import { useEffect, useId, useRef, useState } from "react";

import { useAuth } from "../../auth/authContext";
import { ApiError } from "../../api/client";
import { createNote, deleteNote, getNotes, updateNote } from "../../api/notes";
import type { Note } from "../../types";
import DeleteNoteDialog from "./DeleteNoteDialog";
import "./ApplicationNotesPanel.css";

interface ApplicationNotesPanelProps {
    token: string | null | undefined;
    applicationId: number;
    onCountChange: (count: number | null) => void;
}

const NOTE_CONTENT_MAX_LENGTH = 10000;

function formatNoteDateTime(value: string): string {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Unknown date";
    }

    return date.toLocaleString(undefined, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

function getErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof ApiError && error.message.trim()) {
        return error.message;
    }

    return fallback;
}

function validateNoteContent(value: string): string | null {
    const trimmed = value.trim();

    if (!trimmed) {
        return "Note content is required.";
    }

    if (trimmed.length > NOTE_CONTENT_MAX_LENGTH) {
        return `Note content must not exceed ${NOTE_CONTENT_MAX_LENGTH} characters.`;
    }

    return null;
}

function getNotePreview(content: string): string {
    const normalized = content.trim().replace(/\s+/g, " ");

    if (normalized.length <= 160) {
        return normalized;
    }

    return `${normalized.slice(0, 157)}...`;
}

export default function ApplicationNotesPanel({
    token,
    applicationId,
    onCountChange,
}: ApplicationNotesPanelProps) {
    const { logout } = useAuth();
    const composerId = useId();
    const composerCounterId = `${composerId}-counter`;
    const composerErrorId = `${composerId}-error`;
    const [notes, setNotes] = useState<Note[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);

    const [draftContent, setDraftContent] = useState("");
    const [createError, setCreateError] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);

    const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
    const [editDraftContent, setEditDraftContent] = useState("");
    const [editError, setEditError] = useState<string | null>(null);
    const [savingNoteId, setSavingNoteId] = useState<number | null>(null);

    const [deleteCandidate, setDeleteCandidate] = useState<Note | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const [deletingNoteId, setDeletingNoteId] = useState<number | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [pendingDeleteFocusTarget, setPendingDeleteFocusTarget] = useState<
        number | "composer" | null
    >(null);

    const isMountedRef = useRef(true);
    const notesRef = useRef<Note[]>([]);
    const editDraftRef = useRef("");
    const mutationLockRef = useRef(false);
    const mutationVersionRef = useRef(0);
    const composerTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const editTextareaRef = useRef<HTMLTextAreaElement | null>(null);
    const createButtonRef = useRef<HTMLButtonElement | null>(null);
    const editButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});
    const deleteButtonRefs = useRef<Record<number, HTMLButtonElement | null>>({});

    useEffect(() => {
        isMountedRef.current = true;

        return () => {
            isMountedRef.current = false;
        };
    }, []);

    useEffect(() => {
        notesRef.current = notes;
    }, [notes]);

    useEffect(() => {
        editDraftRef.current = editDraftContent;
    }, [editDraftContent]);

    useEffect(() => {
        if (editingNoteId === null) {
            return;
        }

        editTextareaRef.current?.focus();
    }, [editingNoteId]);

    useEffect(() => {
        if (pendingDeleteFocusTarget === null) {
            return;
        }

        if (deleteCandidate !== null || deletingNoteId !== null) {
            return;
        }

        const target =
            pendingDeleteFocusTarget === "composer"
                ? null
                : deleteButtonRefs.current[pendingDeleteFocusTarget] ?? null;

        window.requestAnimationFrame(() => {
            if (!isMountedRef.current) {
                return;
            }

            const fallback =
                pendingDeleteFocusTarget === "composer"
                    ? composerTextareaRef.current
                    : target ?? composerTextareaRef.current;

            if (fallback && fallback.isConnected) {
                fallback.focus();
            }

            setPendingDeleteFocusTarget(null);
        });
    }, [deleteCandidate, deletingNoteId, notes, pendingDeleteFocusTarget]);



    useEffect(() => {
        let isActive = true;
        const requestVersion = mutationVersionRef.current;

        async function loadNotes(): Promise<void> {
            if (!token) {
                if (isActive && requestVersion === mutationVersionRef.current) {
                    setNotes([]);
                    setIsLoading(false);
                    setError("Your session is unavailable. Please log in again.");
                    onCountChange(null);
                }
                return;
            }

            setIsLoading(true);
            setError(null);

            try {
                const response = await getNotes(token, applicationId);

                if (!isActive || requestVersion !== mutationVersionRef.current) {
                    return;
                }

                setNotes(response.notes);
                setError(null);
                onCountChange(response.count);
            } catch (err) {
                if (!isActive || requestVersion !== mutationVersionRef.current) {
                    return;
                }

                if (err instanceof ApiError && err.status === 401) {
                    logout();
                    return;
                }

                setError(getErrorMessage(err, "Unable to load notes. Please try again."));
                onCountChange(null);
            } finally {
                if (isActive) {
                    setIsLoading(false);
                }
            }
        }

        void loadNotes();

        return () => {
            isActive = false;
        };
    }, [applicationId, logout, onCountChange, refreshKey, token]);

    function handleRetry(): void {
        setRefreshKey((current) => current + 1);
    }

    async function handleCreateNote(): Promise<void> {
        const validationError = validateNoteContent(draftContent);
        if (validationError) {
            setCreateError(validationError);
            window.requestAnimationFrame(() => {
                if (isMountedRef.current) {
                    composerTextareaRef.current?.focus();
                }
            });
            return;
        }

        if (!token) {
            setCreateError("Your session is unavailable. Please log in again.");
            return;
        }

        if (mutationLockRef.current) {
            return;
        }

        mutationLockRef.current = true;
        const normalizedContent = draftContent.trim();
        setIsCreating(true);
        setCreateError(null);
        setSuccessMessage(null);

        try {
            const response = await createNote(token, applicationId, {
                content: normalizedContent,
            });

            if (!isMountedRef.current) {
                return;
            }

            const nextNotes = [response.note, ...notesRef.current];
            notesRef.current = nextNotes;
            mutationVersionRef.current += 1;
            setNotes(nextNotes);
            onCountChange(nextNotes.length);
            setDraftContent("");
            setCreateError(null);
            setSuccessMessage("Note added.");
            window.requestAnimationFrame(() => {
                if (isMountedRef.current) {
                    composerTextareaRef.current?.focus();
                }
            });
        } catch (err) {
            if (!isMountedRef.current) {
                return;
            }

            if (err instanceof ApiError && err.status === 401) {
                logout();
                return;
            }

            setCreateError(
                getErrorMessage(err, "Unable to save note. Please try again."),
            );
            window.requestAnimationFrame(() => {
                if (isMountedRef.current) {
                    composerTextareaRef.current?.focus();
                }
            });
        } finally {
            mutationLockRef.current = false;
            if (isMountedRef.current) {
                setIsCreating(false);
            }
        }
    }

    function handleStartEdit(note: Note): void {
        if (
            mutationLockRef.current ||
            isCreating ||
            savingNoteId !== null ||
            deletingNoteId !== null
        ) {
            return;
        }

        setSuccessMessage(null);
        setEditError(null);
        setEditingNoteId(note.id);
        setEditDraftContent(note.content);
    }

    function handleCancelEdit(noteId: number): void {
        if (savingNoteId === noteId) {
            return;
        }

        setEditingNoteId(null);
        setEditDraftContent("");
        setEditError(null);
        window.requestAnimationFrame(() => {
            if (isMountedRef.current) {
                editButtonRefs.current[noteId]?.focus();
            }
        });
    }

    async function handleSaveEdit(noteId: number): Promise<void> {
        if (mutationLockRef.current) {
            return;
        }

        const validationError = validateNoteContent(editDraftRef.current);
        if (validationError) {
            setEditError(validationError);
            window.requestAnimationFrame(() => {
                if (isMountedRef.current) {
                    editTextareaRef.current?.focus();
                }
            });
            return;
        }

        if (!token) {
            setEditError("Your session is unavailable. Please log in again.");
            return;
        }

        mutationLockRef.current = true;
        const normalizedContent = editDraftRef.current.trim();
        setSavingNoteId(noteId);
        setEditError(null);
        setSuccessMessage(null);

        try {
            const response = await updateNote(token, applicationId, noteId, {
                content: normalizedContent,
            });

            if (!isMountedRef.current) {
                return;
            }

            const nextNotes = notesRef.current.map((note) =>
                note.id === noteId ? response.note : note,
            );
            notesRef.current = nextNotes;
            mutationVersionRef.current += 1;
            setNotes(nextNotes);
            setEditingNoteId(null);
            setEditDraftContent("");
            setEditError(null);
            setSuccessMessage("Note updated.");
            window.requestAnimationFrame(() => {
                if (isMountedRef.current) {
                    editButtonRefs.current[noteId]?.focus();
                }
            });
        } catch (err) {
            if (!isMountedRef.current) {
                return;
            }

            if (err instanceof ApiError && err.status === 401) {
                logout();
                return;
            }

            setEditError(
                getErrorMessage(err, "Unable to update note. Please try again."),
            );
            window.requestAnimationFrame(() => {
                if (isMountedRef.current) {
                    editTextareaRef.current?.focus();
                }
            });
        } finally {
            mutationLockRef.current = false;
            if (isMountedRef.current) {
                setSavingNoteId(null);
            }
        }
    }

    function handleOpenDelete(note: Note): void {
        if (
            mutationLockRef.current ||
            isCreating ||
            savingNoteId !== null ||
            deletingNoteId !== null
        ) {
            return;
        }

        setSuccessMessage(null);
        setDeleteCandidate(note);
        setDeleteError(null);
    }

    function handleCloseDeleteDialog(): void {
        if (deletingNoteId !== null) {
            return;
        }

        setDeleteCandidate(null);
        setDeleteError(null);
    }

    async function handleConfirmDelete(): Promise<void> {
        if (!deleteCandidate || mutationLockRef.current) {
            return;
        }

        if (!token) {
            setDeleteError("Your session is unavailable. Please log in again.");
            return;
        }

        const noteId = deleteCandidate.id;
        const currentNotes = notesRef.current;
        const deletedIndex = currentNotes.findIndex((note) => note.id === noteId);
        const fallbackNotes = currentNotes.filter((note) => note.id !== noteId);
        const fallbackFocusTarget: number | "composer" =
            fallbackNotes[deletedIndex]?.id ??
            fallbackNotes[deletedIndex - 1]?.id ??
            "composer";

        mutationLockRef.current = true;
        setDeletingNoteId(noteId);
        setDeleteError(null);
        setSuccessMessage(null);

        try {
            await deleteNote(token, applicationId, noteId);

            if (!isMountedRef.current) {
                return;
            }

            const nextNotes = notesRef.current.filter((note) => note.id !== noteId);
            notesRef.current = nextNotes;
            mutationVersionRef.current += 1;
            setNotes(nextNotes);
            onCountChange(nextNotes.length);
            if (editingNoteId === noteId) {
                setEditingNoteId(null);
                setEditDraftContent("");
                setEditError(null);
            }
            // Set focus target before closing dialog so the post-close effect wins over overlay restore.
            setPendingDeleteFocusTarget(fallbackFocusTarget);
            setDeleteCandidate(null);
            setDeleteError(null);
            setSuccessMessage("Note deleted.");
        } catch (err) {
            if (!isMountedRef.current) {
                return;
            }

            if (err instanceof ApiError && err.status === 401) {
                logout();
                return;
            }

            setDeleteError(
                getErrorMessage(err, "Unable to delete note. Please try again."),
            );
        } finally {
            mutationLockRef.current = false;
            if (isMountedRef.current) {
                setDeletingNoteId(null);
            }
        }
    }

    const composerTrimmedLength = draftContent.trim().length;
    const composerTooLong = composerTrimmedLength > NOTE_CONTENT_MAX_LENGTH;
    const composerHasError = Boolean(createError);
    const composerDescribedBy = composerHasError
        ? `${composerCounterId} ${composerErrorId}`
        : composerCounterId;
    const isAnyMutationActive =
        isCreating || savingNoteId !== null || deletingNoteId !== null;

    return (
        <div className="application-notes-panel">
            <section className="application-notes-composer" aria-label="Add note">
                <div className="application-notes-composer-header">
                    <div>
                        <h3 className="application-notes-composer-title">Add a note</h3>
                        <p className="application-notes-composer-hint">
                            Keep track of updates, follow-ups, and context for this application.
                        </p>
                    </div>
                </div>

                <label className="application-notes-label" htmlFor={composerId}>
                    Note
                </label>
                <textarea
                    id={composerId}
                    ref={composerTextareaRef}
                    className="application-notes-textarea"
                    value={draftContent}
                    onChange={(event) => {
                        setDraftContent(event.target.value);
                        if (createError) {
                            setCreateError(null);
                        }
                    }}
                    rows={3}
                    maxLength={NOTE_CONTENT_MAX_LENGTH + 200}
                    disabled={isCreating}
                    aria-invalid={composerHasError}
                    aria-describedby={composerDescribedBy}
                    placeholder="Add a note about this application..."
                />

                <div className="application-notes-composer-footer">
                    <p
                        id={composerCounterId}
                        className={`application-notes-counter${
                            composerTooLong ? " is-error" : ""
                        }`}
                        aria-live="polite"
                    >
                        {composerTrimmedLength}/{NOTE_CONTENT_MAX_LENGTH}
                    </p>

                    <div className="application-notes-composer-actions">
                        <button
                            type="button"
                            className="secondary-button application-notes-button"
                            onClick={() => {
                                setDraftContent("");
                                setCreateError(null);
                                composerTextareaRef.current?.focus();
                            }}
                            disabled={isCreating || draftContent.length === 0}
                        >
                            Cancel
                        </button>
                        <button
                            ref={createButtonRef}
                            type="button"
                            className="primary-button application-notes-button"
                            onClick={() => {
                                void handleCreateNote();
                            }}
                            disabled={isAnyMutationActive}
                        >
                            {isCreating ? "Saving..." : "Save note"}
                        </button>
                    </div>
                </div>

                <p className="application-notes-status-message" role="status" aria-live="polite">
                    {isCreating ? "Saving note..." : (successMessage ?? "")}
                </p>

                {createError && (
                    <p
                        id={composerErrorId}
                        className="application-notes-inline-error"
                        role="alert"
                    >
                        {createError}
                    </p>
                )}
            </section>

            {isLoading ? (
                <p className="application-notes-panel-status" role="status">
                    Loading notes...
                </p>
            ) : error ? (
                <div className="application-notes-panel-error" role="alert">
                    <p className="application-notes-panel-error-message">{error}</p>
                    <button
                        type="button"
                        className="secondary-button application-notes-panel-retry"
                        onClick={handleRetry}
                    >
                        Try again
                    </button>
                </div>
            ) : (
                <section className="application-notes-saved" aria-labelledby="application-notes-saved-title">
                    <div className="application-notes-saved-header">
                        <h3 id="application-notes-saved-title" className="application-notes-saved-title">
                            Saved notes
                        </h3>
                    </div>

                    {notes.length === 0 ? (
                        <div className="application-notes-panel-empty">
                            <p className="application-notes-panel-empty-title">No saved notes yet</p>
                            <p className="application-notes-panel-empty-copy">
                                Add your first note above to keep important context with this
                                application.
                            </p>
                        </div>
                    ) : (
                <ul className="application-notes-list" aria-label="Application notes">
                    {notes.map((note) => {
                        const isEditing = editingNoteId === note.id;
                        const isSaving = savingNoteId === note.id;
                        const createdLabel = formatNoteDateTime(note.createdAt);
                        const showUpdated = note.updatedAt !== note.createdAt;
                        const updatedLabel = showUpdated
                            ? formatNoteDateTime(note.updatedAt)
                            : null;
                        const editCounterId = `note-edit-${note.id}-counter`;
                        const editErrorId = `note-edit-${note.id}-error`;
                        const editDescribedBy = editError && isEditing
                            ? `${editCounterId} ${editErrorId}`
                            : editCounterId;
                        const editTrimmedLength = editDraftContent.trim().length;
                        const editTooLong = editTrimmedLength > NOTE_CONTENT_MAX_LENGTH;

                        return (
                            <li key={note.id} className="application-notes-item">
                                <article className="application-notes-card">
                                    {isEditing ? (
                                        <div className="application-notes-edit">
                                            <label
                                                className="application-notes-label"
                                                htmlFor={`note-edit-${note.id}`}
                                            >
                                                Edit note
                                            </label>
                                            <textarea
                                                id={`note-edit-${note.id}`}
                                                ref={editTextareaRef}
                                                className="application-notes-textarea application-notes-textarea-edit"
                                                value={editDraftContent}
                                                onChange={(event) => {
                                                    setEditDraftContent(event.target.value);
                                                    if (editError) {
                                                        setEditError(null);
                                                    }
                                                }}
                                                rows={5}
                                                maxLength={NOTE_CONTENT_MAX_LENGTH + 200}
                                                disabled={isSaving}
                                                aria-invalid={Boolean(editError)}
                                                aria-describedby={editDescribedBy}
                                            />
                                            <div className="application-notes-composer-footer">
                                                <p
                                                    id={editCounterId}
                                                    className={`application-notes-counter${
                                                        editTooLong ? " is-error" : ""
                                                    }`}
                                                    aria-live="polite"
                                                >
                                                    {editTrimmedLength}/{NOTE_CONTENT_MAX_LENGTH}
                                                </p>
                                                <div className="application-notes-composer-actions">
                                                    <button
                                                        type="button"
                                                        className="secondary-button application-notes-button"
                                                        onClick={() => handleCancelEdit(note.id)}
                                                        disabled={isSaving}
                                                    >
                                                        Cancel
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="primary-button application-notes-button"
                                                        onClick={() => {
                                                            void handleSaveEdit(note.id);
                                                        }}
                                                        disabled={isSaving}
                                                    >
                                                        {isSaving ? "Saving..." : "Save changes"}
                                                    </button>
                                                </div>
                                            </div>
                                            <p className="application-notes-status-message" role="status" aria-live="polite">
                                                {isSaving ? "Saving changes..." : ""}
                                            </p>
                                            {editError && (
                                                <p
                                                    id={editErrorId}
                                                    className="application-notes-inline-error"
                                                    role="alert"
                                                >
                                                    {editError}
                                                </p>
                                            )}
                                        </div>
                                    ) : (
                                        <>
                                            <p className="application-notes-content">{note.content}</p>

                                            <div className="application-notes-card-footer">
                                                <p className="application-notes-meta">
                                                    <span>Created {createdLabel}</span>
                                                    {updatedLabel && <span>Updated {updatedLabel}</span>}
                                                </p>

                                                <div className="application-notes-actions">
                                                    <button
                                                        ref={(element) => {
                                                            editButtonRefs.current[note.id] = element;
                                                        }}
                                                        type="button"
                                                        className="application-notes-action-button"
                                                        onClick={() => handleStartEdit(note)}
                                                        disabled={isAnyMutationActive}
                                                        aria-label={`Edit note created ${createdLabel}`}
                                                    >
                                                        Edit
                                                    </button>
                                                    <button
                                                        ref={(element) => {
                                                            deleteButtonRefs.current[note.id] = element;
                                                        }}
                                                        type="button"
                                                        className="application-notes-action-button application-notes-action-button-danger"
                                                        onClick={() => handleOpenDelete(note)}
                                                        disabled={isAnyMutationActive}
                                                        aria-label={`Delete note created ${createdLabel}`}
                                                    >
                                                        Delete
                                                    </button>
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </article>
                            </li>
                        );
                    })}
                </ul>
                    )}
                </section>
            )}

            <DeleteNoteDialog
                isOpen={deleteCandidate !== null}
                notePreview={deleteCandidate ? getNotePreview(deleteCandidate.content) : null}
                createdAtLabel={
                    deleteCandidate ? formatNoteDateTime(deleteCandidate.createdAt) : null
                }
                onCancel={handleCloseDeleteDialog}
                onConfirm={() => {
                    void handleConfirmDelete();
                }}
                isDeleting={deletingNoteId !== null}
                error={deleteError}
            />
        </div>
    );
}
