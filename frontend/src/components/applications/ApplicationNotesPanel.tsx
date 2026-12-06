import { useEffect, useState } from "react";

import { useAuth } from "../../auth/authContext";
import { ApiError } from "../../api/client";
import { getNotes } from "../../api/notes";
import type { Note } from "../../types";
import "./ApplicationNotesPanel.css";

interface ApplicationNotesPanelProps {
    token: string | null | undefined;
    applicationId: number;
    onCountChange: (count: number | null) => void;
}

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

function getErrorMessage(error: unknown): string {
    if (error instanceof ApiError && error.message.trim()) {
        return error.message;
    }

    return "Unable to load notes. Please try again.";
}

export default function ApplicationNotesPanel({
    token,
    applicationId,
    onCountChange,
}: ApplicationNotesPanelProps) {
    const { logout } = useAuth();
    const [notes, setNotes] = useState<Note[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [refreshKey, setRefreshKey] = useState(0);

    useEffect(() => {
        let isActive = true;

        async function loadNotes(): Promise<void> {
            if (!token) {
                if (isActive) {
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

                if (!isActive) {
                    return;
                }

                setNotes(response.notes);
                setError(null);
                onCountChange(response.count);
            } catch (err) {
                if (!isActive) {
                    return;
                }

                if (err instanceof ApiError && err.status === 401) {
                    logout();
                    return;
                }

                setError(getErrorMessage(err));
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

    if (isLoading) {
        return (
            <div className="application-notes-panel">
                <p className="application-notes-panel-status" role="status">
                    Loading notes...
                </p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="application-notes-panel">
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
            </div>
        );
    }

    if (notes.length === 0) {
        return (
            <div className="application-notes-panel">
                <p className="application-notes-panel-empty">No notes yet.</p>
            </div>
        );
    }

    return (
        <div className="application-notes-panel">
            <ul className="application-notes-list" aria-label="Application notes">
                {notes.map((note) => {
                    const createdLabel = formatNoteDateTime(note.createdAt);
                    const showUpdated = note.updatedAt !== note.createdAt;
                    const updatedLabel = showUpdated
                        ? formatNoteDateTime(note.updatedAt)
                        : null;

                    return (
                        <li key={note.id} className="application-notes-item">
                            <article className="application-notes-card">
                                <p className="application-notes-content">{note.content}</p>
                                <p className="application-notes-meta">
                                    <span>Created {createdLabel}</span>
                                    {updatedLabel && <span>Updated {updatedLabel}</span>}
                                </p>
                            </article>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
