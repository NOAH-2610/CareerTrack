import { useEffect, useState } from "react";

import { useAuth } from "../../auth/authContext";
import { ApiError } from "../../api/client";
import { getInterviews } from "../../api/interviews";
import type { Interview, InterviewType } from "../../types";
import { formatInterviewDateTime } from "./applicationDateTime";
import "./ApplicationInterviewsPanel.css";

interface ApplicationInterviewsPanelProps {
    token: string | null | undefined;
    applicationId: number;
    onCountChange: (count: number | null) => void;
}

const interviewTypeLabels: Record<InterviewType, string> = {
    PHONE: "Phone Interview",
    TECHNICAL: "Technical Interview",
    HR: "HR Interview",
    MANAGERIAL: "Managerial Interview",
    FINAL: "Final Interview",
    OTHER: "Other Interview",
};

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

export default function ApplicationInterviewsPanel({
    token,
    applicationId,
    onCountChange,
}: ApplicationInterviewsPanelProps) {
    const { logout } = useAuth();
    const [interviews, setInterviews] = useState<Interview[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);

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

                setInterviews(response.interviews);
                onCountChange(response.interviews.length);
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

    return (
        <div className="application-interviews-panel">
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
                    <div className="application-interviews-empty">
                        <p className="application-interviews-empty-title">No interviews yet</p>
                        <p className="application-interviews-empty-copy">
                            Interviews you add for this application will appear here.
                        </p>
                    </div>
                ) : null}

                {!isLoading && !loadError && interviews.length > 0 ? (
                    <ul className="application-interviews-list" aria-label="Saved interviews">
                        {interviews.map((interview) => {
                            const scheduledAtLabel =
                                formatInterviewDateTime(interview.scheduledAt) ??
                                "Unknown date/time";
                            const location = getDisplayText(interview.location);
                            const meetingHref = getSafeMeetingHref(interview.meetingUrl);
                            const meetingLabel = getDisplayText(interview.meetingUrl);
                            const notes = interview.notes?.trim() ? interview.notes : null;

                            return (
                                <li key={interview.id} className="application-interviews-item">
                                    <article className="application-interviews-card">
                                        <div className="application-interviews-card-header">
                                            <p className="application-interviews-type">
                                                <span className="application-interviews-type-badge">
                                                    {getInterviewTypeLabel(interview.type)}
                                                </span>
                                            </p>
                                        </div>

                                        <dl className="application-interviews-details">
                                            <div className="application-interviews-detail">
                                                <dt className="application-interviews-detail-label">
                                                    Scheduled
                                                </dt>
                                                <dd className="application-interviews-detail-value application-interviews-schedule">
                                                    {scheduledAtLabel}
                                                </dd>
                                            </div>

                                            <div className="application-interviews-detail">
                                                <dt className="application-interviews-detail-label">
                                                    Location
                                                </dt>
                                                <dd className="application-interviews-detail-value">
                                                    {location ?? "—"}
                                                </dd>
                                            </div>

                                            <div className="application-interviews-detail">
                                                <dt className="application-interviews-detail-label">
                                                    Meeting link
                                                </dt>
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
                                    </article>
                                </li>
                            );
                        })}
                    </ul>
                ) : null}
            </section>
        </div>
    );
}
