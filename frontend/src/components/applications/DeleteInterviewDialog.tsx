import { useId } from "react";

import ApplicationOverlay from "./ApplicationOverlay";
import "./DeleteInterviewDialog.css";

export interface DeleteInterviewDialogProps {
    isOpen: boolean;
    interviewTypeLabel: string | null;
    scheduledAtLabel: string | null;
    onCancel: () => void;
    onConfirm: () => void;
    isDeleting?: boolean;
    error?: string | null;
}

export default function DeleteInterviewDialog({
    isOpen,
    interviewTypeLabel,
    scheduledAtLabel,
    onCancel,
    onConfirm,
    isDeleting = false,
    error = null,
}: DeleteInterviewDialogProps) {
    const descriptionId = useId();
    const errorId = useId();

    if (interviewTypeLabel === null || scheduledAtLabel === null) {
        return null;
    }

    return (
        <ApplicationOverlay
            isOpen={isOpen}
            onClose={onCancel}
            variant="dialog"
            ariaLabel="Delete interview"
            ariaDescribedBy={error ? `${descriptionId} ${errorId}` : descriptionId}
        >
            <div className="application-delete-interview-dialog">
                <header className="application-delete-interview-dialog-header">
                    <p className="application-delete-interview-dialog-eyebrow">
                        Confirm deletion
                    </p>
                    <h2 className="application-delete-interview-dialog-title">
                        Delete interview?
                    </h2>
                    <p
                        id={descriptionId}
                        className="application-delete-interview-dialog-warning"
                    >
                        This action is permanent and cannot be undone. The interview
                        will be removed from this application.
                    </p>
                </header>

                <div className="application-delete-interview-dialog-summary">
                    <p className="application-delete-interview-dialog-meta">
                        {interviewTypeLabel}
                    </p>
                    <p className="application-delete-interview-dialog-preview">
                        {scheduledAtLabel}
                    </p>
                </div>

                {error ? (
                    <p
                        id={errorId}
                        className="application-delete-interview-dialog-error"
                        role="alert"
                    >
                        {error}
                    </p>
                ) : null}

                <p
                    className="application-delete-interview-dialog-status"
                    role="status"
                    aria-live="polite"
                >
                    {isDeleting ? "Deleting interview..." : ""}
                </p>

                <footer className="application-delete-interview-dialog-actions">
                    <button
                        type="button"
                        className="application-delete-interview-dialog-button application-delete-interview-dialog-button-secondary"
                        onClick={onCancel}
                        disabled={isDeleting}
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        className="application-delete-interview-dialog-button application-delete-interview-dialog-button-danger"
                        onClick={onConfirm}
                        disabled={isDeleting}
                        aria-busy={isDeleting}
                    >
                        {isDeleting ? "Deleting..." : "Delete interview"}
                    </button>
                </footer>
            </div>
        </ApplicationOverlay>
    );
}
