import { Link } from "react-router-dom";

import type { InterviewSummary, InterviewType } from "../../types";
import {
    formatInterviewDateTimeParts,
} from "../applications/applicationDateTime";
import "./UpcomingInterviews.css";

interface UpcomingInterviewsProps {
    interviews: InterviewSummary[];
    isLoading: boolean;
    error: string | null;
    onRetry: () => void;
}

const interviewTypeLabels: Record<InterviewType, string> = {
    PHONE: "Phone",
    TECHNICAL: "Technical",
    HR: "HR",
    MANAGERIAL: "Managerial",
    FINAL: "Final",
    OTHER: "Other",
};

function getInterviewTypeLabel(type: InterviewType): string {
    return interviewTypeLabels[type] ?? type;
}

function getMethodLabel(interview: InterviewSummary): string | null {
    const meetingUrl = getSafeMeetingUrl(interview.meetingUrl);
    if (meetingUrl) {
        return "Video interview";
    }
    const location = interview.location?.trim();
    if (location) {
        return location;
    }
    return null;
}

function getSafeMeetingUrl(value: string | null | undefined): string | null {
    if (typeof value !== "string") {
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

function getApplicationLinkLabel(
    action: "View" | "Open",
    companyName: string | null | undefined,
    position: string | null | undefined,
): string {
    const safePosition = position?.trim();
    const safeCompany = companyName?.trim();

    if (safePosition && safeCompany) {
        return `${action} application for ${safePosition} at ${safeCompany}`;
    }
    if (safePosition) {
        return `${action} application for ${safePosition}`;
    }
    if (safeCompany) {
        return `${action} application at ${safeCompany}`;
    }
    return `${action} application`;
}

export default function UpcomingInterviews({
    interviews,
    isLoading,
    error,
    onRetry,
}: UpcomingInterviewsProps) {
    const nextInterview = interviews[0] ?? null;

    return (
        <section
            className="upcoming-interviews-section"
            aria-labelledby="upcoming-interviews-heading"
        >
            <div className="upcoming-interviews-section-header">
                <div>
                    <p className="upcoming-interviews-eyebrow">Schedule</p>
                    <h2 id="upcoming-interviews-heading">Upcoming Interviews</h2>
                    <p className="upcoming-interviews-subtitle">
                        Your next conversations, ordered by date and time.
                    </p>
                </div>
            </div>

            {isLoading && (
                <div className="upcoming-interviews-state" role="status" aria-live="polite">
                    <span className="upcoming-interviews-spinner" aria-hidden="true" />
                    <p>Loading upcoming interviews...</p>
                </div>
            )}

            {!isLoading && error && (
                <div className="upcoming-interviews-state upcoming-interviews-state-error" role="alert">
                    <p className="upcoming-interviews-error-title">Unable to load upcoming interviews</p>
                    <p className="upcoming-interviews-error-message">{error}</p>
                    <button type="button" className="upcoming-interviews-retry" onClick={onRetry}>
                        Try again
                    </button>
                </div>
            )}

            {!isLoading && !error && interviews.length === 0 && (
                <div className="upcoming-interviews-state upcoming-interviews-empty">
                    <p className="upcoming-interviews-empty-title">No upcoming interviews scheduled.</p>
                    <p className="upcoming-interviews-empty-message">
                        When you schedule an interview, it will appear here so you can prepare for what&apos;s next.
                    </p>
                    <Link className="upcoming-interviews-link" to="/applications">
                        Go to Applications
                    </Link>
                </div>
            )}

            {!isLoading && !error && nextInterview && (() => {
                const nextInterviewDateTime = formatInterviewDateTimeParts(nextInterview.scheduledAt);
                const nextMeetingUrl = getSafeMeetingUrl(nextInterview.meetingUrl);
                const nextCompanyName = nextInterview.application.company?.name;
                const nextPosition = nextInterview.application.position;

                return (
                <div className="upcoming-interviews-grid">
                    <article className="next-interview-card" aria-labelledby="next-interview-heading">
                        <div className="next-interview-card-top">
                            <div className="next-interview-badge-row">
                                <span className="next-interview-badge">
                                    <span className="next-interview-badge-dot" aria-hidden="true" />
                                    Next scheduled interview
                                </span>
                                <span className="interview-type-pill interview-type-pill-muted">
                                    {getInterviewTypeLabel(nextInterview.type)}
                                </span>
                            </div>
                            <p id="next-interview-heading" className="next-interview-company">
                                {nextCompanyName?.trim() || "Unknown company"}
                            </p>
                            <p className="next-interview-position">{nextPosition?.trim() || "Untitled position"}</p>
                        </div>

                        <dl className="next-interview-details">
                            <div className="next-interview-detail">
                                <dt>Date</dt>
                                <dd>{nextInterviewDateTime?.date ?? "Date unavailable"}</dd>
                            </div>
                            <div className="next-interview-detail">
                                <dt>Time</dt>
                                <dd>{nextInterviewDateTime?.time ?? "Time unavailable"}</dd>
                            </div>
                            <div className="next-interview-detail">
                                <dt>{nextMeetingUrl ? "Meeting" : "Location"}</dt>
                                <dd>
                                    {nextMeetingUrl ? (
                                        <a
                                            className="next-interview-meeting-link"
                                            href={nextMeetingUrl}
                                            target="_blank"
                                            rel="noreferrer noopener"
                                        >
                                            Join meeting
                                        </a>
                                    ) : (
                                        nextInterview.location?.trim() || "Not provided"
                                    )}
                                </dd>
                            </div>
                        </dl>

                        <div className="next-interview-footer">
                            <p className="next-interview-context">
                                {getMethodLabel(nextInterview)
                                    ? `Format: ${getMethodLabel(nextInterview)}`
                                    : "Review the application details before your interview."}
                            </p>
                            <Link
                                className="next-interview-action"
                                to={`/applications?applicationId=${nextInterview.applicationId}`}
                                aria-label={getApplicationLinkLabel("Open", nextCompanyName, nextPosition)}
                            >
                                Open application
                            </Link>
                        </div>
                    </article>

                    <div className="upcoming-interviews-list-card">
                        <div className="upcoming-interviews-list-header">
                            <h3>Upcoming interviews</h3>
                            <p className="upcoming-interviews-count">
                                {interviews.length} scheduled
                            </p>
                        </div>

                        <ul className="upcoming-interviews-list">
                            {interviews.map((interview, index) => {
                                const dateTimeParts = formatInterviewDateTimeParts(interview.scheduledAt);
                                const dateTimeLabel = dateTimeParts?.dateTime ?? null;
                                const metaParts = [dateTimeLabel];
                                const location = interview.location?.trim();
                                const meetingUrl = getSafeMeetingUrl(interview.meetingUrl);
                                if (location) {
                                    metaParts.push(location);
                                } else if (meetingUrl) {
                                    metaParts.push("Video interview");
                                }

                                return (
                                    <li className="upcoming-interview-item" key={interview.id}>
                                        <div className="upcoming-interview-main">
                                            <div className="upcoming-interview-title-row">
                                                <p className="upcoming-interview-company">
                                                    {interview.application.company?.name?.trim() || "Unknown company"}
                                                </p>
                                                <span
                                                    className={`interview-type-pill ${
                                                        index === 0
                                                            ? "interview-type-pill-primary"
                                                            : "interview-type-pill-muted"
                                                    }`}
                                                >
                                                    {getInterviewTypeLabel(interview.type)}
                                                </span>
                                            </div>
                                            <p className="upcoming-interview-position">
                                                {interview.application.position?.trim() || "Untitled position"}
                                            </p>
                                            <p className="upcoming-interview-meta">
                                                {metaParts.filter(Boolean).join(" · ") || "Schedule unavailable"}
                                            </p>
                                            {meetingUrl && (
                                                <a
                                                    className="upcoming-interview-meeting-link"
                                                    href={meetingUrl}
                                                    target="_blank"
                                                    rel="noreferrer noopener"
                                                >
                                                    Meeting link
                                                </a>
                                            )}
                                        </div>
                                        <div className="upcoming-interview-side">
                                            {index === 0 && (
                                                <span className="upcoming-interview-next-label">Next</span>
                                            )}
                                            <Link
                                                className="upcoming-interview-open"
                                                to={`/applications?applicationId=${interview.applicationId}`}
                                                aria-label={getApplicationLinkLabel(
                                                    "View",
                                                    interview.application.company?.name,
                                                    interview.application.position,
                                                )}
                                            >
                                                View application
                                            </Link>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                </div>
                );
            })()}
        </section>
    );
}
