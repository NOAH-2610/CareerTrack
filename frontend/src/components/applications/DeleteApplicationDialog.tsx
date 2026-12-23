import { useId } from "react";

import type { ApplicationDeletionRestriction } from "../../api/applications";
import type { Application, Company } from "../../types";
import ApplicationOverlay from "./ApplicationOverlay";
import "./DeleteApplicationDialog.css";

export interface DeleteApplicationDialogProps {
    isOpen: boolean;
    application: Application | null;
    company: Company | null;
    onCancel: () => void;
    onConfirm: (application: Application) => void;
    isDeleting?: boolean;
    error?: string | null;
    restriction?: ApplicationDeletionRestriction | null;
    getRestoreFocusTarget?: () => HTMLElement | null;
}

function buildDeletionGuidance(
    notesCount: number | null,
    interviewCount: number | null,
): string {
    const hasNotes = notesCount !== null && notesCount > 0;
    const hasInterviews = interviewCount !== null && interviewCount > 0;

    if (hasNotes && hasInterviews) {
        if (notesCount === 1 && interviewCount === 1) {
            return "Delete this note and this interview first.";
        }

        if (notesCount === 1) {
            return "Delete this note and these interviews first.";
        }

        if (interviewCount === 1) {
            return "Delete these notes and this interview first.";
        }

        return "Delete these notes and interviews first.";
    }

    if (hasNotes) {
        return notesCount === 1
            ? "Delete this note first."
            : "Delete these notes first.";
    }

    return interviewCount === 1
        ? "Delete this interview first."
        : "Delete these interviews first.";
}

export default function DeleteApplicationDialog({
    isOpen,
    application,
    company,
    onCancel,
    onConfirm,
    isDeleting = false,
    error = null,
    restriction = null,
    getRestoreFocusTarget,
}: DeleteApplicationDialogProps) {
    const descriptionId = useId();
    const errorId = useId();

    if (!application) {
        return null;
    }

    const position = application.position.trim() || "Untitled position";
    const companyName =
        company?.name?.trim() ||
        application.company?.name?.trim() ||
        "Unknown company";

    const hasValidCounts =
        restriction !== null &&
        restriction.notesCount !== null &&
        restriction.interviewCount !== null;
    const notesCount = hasValidCounts ? restriction.notesCount : null;
    const interviewCount = hasValidCounts
        ? restriction.interviewCount
        : null;
    const showNotes = notesCount !== null && notesCount > 0;
    const showInterviews = interviewCount !== null && interviewCount > 0;
    const showCountBreakdown = showNotes || showInterviews;
    const fallbackMessage =
        restriction?.message?.trim() ||
        "This application has related notes or interviews that must be removed first.";

    return (
        <ApplicationOverlay
            isOpen={isOpen}
            onClose={onCancel}
            variant="dialog"
            ariaLabel={`Delete application for ${position} at ${companyName}`}
            ariaDescribedBy={
                error || restriction
                    ? `${descriptionId} ${errorId}`
                    : descriptionId
            }
            getRestoreFocusTarget={getRestoreFocusTarget}
        >
            <div className="application-delete-dialog">
                <header className="application-delete-dialog-header">
                    <p className="application-delete-dialog-eyebrow">
                        Confirm deletion
                    </p>
                    <h2 className="application-delete-dialog-title">
                        Delete application?
                    </h2>
                    <p
                        id={descriptionId}
                        className="application-delete-dialog-warning"
                    >
                        This action is permanent and cannot be undone. The
                        application record will be removed from CareerTrack.
                    </p>
                </header>

                <div className="application-delete-dialog-summary">
                    <p className="application-delete-dialog-position">
                        {position}
                    </p>
                    <p className="application-delete-dialog-company">
                        {companyName}
                    </p>
                </div>

                {restriction ? (
                    <div
                        id={errorId}
                        className="application-delete-dialog-error"
                        role="alert"
                    >
                        <p className="application-delete-dialog-error-title">
                            Unable to delete this application
                        </p>

                        {showCountBreakdown ? (
                            <>
                                <p className="application-delete-dialog-error-text">
                                    This application still has associated
                                    records:
                                </p>
                                <ul className="application-delete-dialog-error-list">
                                    {showNotes && (
                                        <li>
                                            {notesCount}{" "}
                                            {notesCount === 1
                                                ? "note"
                                                : "notes"}
                                        </li>
                                    )}
                                    {showInterviews && (
                                        <li>
                                            {interviewCount}{" "}
                                            {interviewCount === 1
                                                ? "interview"
                                                : "interviews"}
                                        </li>
                                    )}
                                </ul>
                                <p className="application-delete-dialog-error-text">
                                    {buildDeletionGuidance(
                                        notesCount,
                                        interviewCount,
                                    )}{" "}
                                    You can then return here and delete the
                                    application.
                                </p>
                            </>
                        ) : (
                            <>
                                <p className="application-delete-dialog-error-text">
                                    {fallbackMessage}
                                </p>
                                <p className="application-delete-dialog-error-text">
                                    Delete the associated notes and interviews
                                    first, then return here to delete the
                                    application.
                                </p>
                            </>
                        )}
                    </div>
                ) : (
                    error && (
                        <p
                            id={errorId}
                            className="application-delete-dialog-error"
                            role="alert"
                        >
                            {error}
                        </p>
                    )
                )}

                <p
                    className="application-delete-dialog-status"
                    role="status"
                    aria-live="polite"
                >
                    {isDeleting ? "Deleting application…" : ""}
                </p>

                <footer className="application-delete-dialog-actions">
                    <button
                        type="button"
                        className="application-delete-dialog-button application-delete-dialog-button-secondary"
                        onClick={onCancel}
                        disabled={isDeleting}
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        className="application-delete-dialog-button application-delete-dialog-button-danger"
                        onClick={() => onConfirm(application)}
                        disabled={isDeleting}
                        aria-busy={isDeleting}
                    >
                        {isDeleting ? "Deleting..." : "Delete application"}
                    </button>
                </footer>
            </div>
        </ApplicationOverlay>
    );
}
