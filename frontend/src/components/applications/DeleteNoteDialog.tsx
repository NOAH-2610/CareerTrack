import { useId } from "react";

import ApplicationOverlay from "./ApplicationOverlay";
import "./DeleteNoteDialog.css";

export interface DeleteNoteDialogProps {
    isOpen: boolean;
    notePreview: string | null;
    createdAtLabel: string | null;
    onCancel: () => void;
    onConfirm: () => void;
    isDeleting?: boolean;
    error?: string | null;
}

export default function DeleteNoteDialog({
    isOpen,
    notePreview,
    createdAtLabel,
    onCancel,
    onConfirm,
    isDeleting = false,
    error = null,
}: DeleteNoteDialogProps) {
    const descriptionId = useId();
    const errorId = useId();

    if (notePreview === null) {
        return null;
    }

    return (
        <ApplicationOverlay
            isOpen={isOpen}
            onClose={onCancel}
            variant="dialog"
            ariaLabel="Delete note"
            ariaDescribedBy={
                error ? `${descriptionId} ${errorId}` : descriptionId
            }
        >
            <div className="application-delete-note-dialog">
                <header className="application-delete-note-dialog-header">
                    <p className="application-delete-note-dialog-eyebrow">
                        Confirm deletion
                    </p>
                    <h2 className="application-delete-note-dialog-title">
                        Delete note?
                    </h2>
                    <p
                        id={descriptionId}
                        className="application-delete-note-dialog-warning"
                    >
                        This action is permanent and cannot be undone. The note
                        will be removed from this application.
                    </p>
                </header>

                <div className="application-delete-note-dialog-summary">
                    {createdAtLabel && (
                        <p className="application-delete-note-dialog-meta">
                            Created {createdAtLabel}
                        </p>
                    )}
                    <p className="application-delete-note-dialog-preview">
                        {notePreview}
                    </p>
                </div>

                {error && (
                    <p
                        id={errorId}
                        className="application-delete-note-dialog-error"
                        role="alert"
                    >
                        {error}
                    </p>
                )}

                <p
                    className="application-delete-note-dialog-status"
                    role="status"
                    aria-live="polite"
                >
                    {isDeleting ? "Deleting note..." : ""}
                </p>

                <footer className="application-delete-note-dialog-actions">
                    <button
                        type="button"
                        className="application-delete-note-dialog-button application-delete-note-dialog-button-secondary"
                        onClick={onCancel}
                        disabled={isDeleting}
                    >
                        Cancel
                    </button>

                    <button
                        type="button"
                        className="application-delete-note-dialog-button application-delete-note-dialog-button-danger"
                        onClick={onConfirm}
                        disabled={isDeleting}
                        aria-busy={isDeleting}
                    >
                        {isDeleting ? "Deleting..." : "Delete note"}
                    </button>
                </footer>
            </div>
        </ApplicationOverlay>
    );
}
