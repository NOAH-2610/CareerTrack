import {
    useId,
    useRef,
    useState,
    type KeyboardEvent,
} from "react";

import type { Application, Company } from "../../types";
import ApplicationInterviewsPanel from "./ApplicationInterviewsPanel";
import ApplicationNotesPanel from "./ApplicationNotesPanel";
import ApplicationOverlay from "./ApplicationOverlay";
import ApplicationStatusBadge from "./ApplicationStatusBadge";
import {
    formatApplicationDate,
    formatCompensation,
    getJobTypeLabel,
} from "./applicationUi";
import "./ApplicationDetailDrawer.css";

const EMPTY_VALUE = "—";

type ApplicationDetailTab = "details" | "notes" | "interviews";

const DETAIL_TABS: ReadonlyArray<{
    id: ApplicationDetailTab;
    label: string;
}> = [
    { id: "details", label: "Details" },
    { id: "notes", label: "Notes" },
    { id: "interviews", label: "Interviews" },
];

interface CountBadge {
    display: string;
    label: string;
}

function getCountBadge(
    count: number | null | undefined,
    singularNoun: string,
    pluralNoun: string,
): CountBadge | null {
    if (
        typeof count !== "number" ||
        !Number.isFinite(count) ||
        !Number.isInteger(count) ||
        count < 0
    ) {
        return null;
    }

    return {
        display: count > 99 ? "99+" : String(count),
        label: `${count} ${count === 1 ? singularNoun : pluralNoun}`,
    };
}

function getSafeJobUrl(value: string | null | undefined): string | null {
    const trimmed = value?.trim();

    if (!trimmed) {
        return null;
    }

    try {
        const url = new URL(trimmed);

        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return null;
        }

        return trimmed;
    } catch {
        return null;
    }
}

export interface ApplicationDetailDrawerProps {
    isOpen: boolean;
    application: Application | null;
    company: Company | null;
    onClose: () => void;
    onEdit: (application: Application) => void;
    onDelete: (application: Application) => void;
    token?: string | null;
    notesCount?: number | null;
    interviewsCount?: number | null;
    getRestoreFocusTarget?: () => HTMLElement | null;
}

function EditIcon() {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            <path d="M4 20h4.2L19 9.2a2.12 2.12 0 0 0-3-3L5.2 17 4 20Z" />
            <path d="m13.8 6.6 3 3" />
        </svg>
    );
}

function DeleteIcon() {
    return (
        <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
        >
            <path d="M4 7h16" />
            <path d="M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
            <path d="m6.5 7 .9 12a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9l.9-12" />
            <path d="M10.2 11v6" />
            <path d="M13.8 11v6" />
        </svg>
    );
}

export default function ApplicationDetailDrawer({
    isOpen,
    application,
    company,
    onClose,
    onEdit,
    onDelete,
    token = null,
    notesCount: notesCountProp = null,
    interviewsCount: interviewsCountProp = null,
    getRestoreFocusTarget,
}: ApplicationDetailDrawerProps) {
    const sectionId = useId();
    const tabsId = useId();
    const [activeTab, setActiveTab] =
        useState<ApplicationDetailTab>("details");
    const tabRefs = useRef<
        Record<ApplicationDetailTab, HTMLButtonElement | null>
    >({
        details: null,
        notes: null,
        interviews: null,
    });
    const [loadedNotesCount, setLoadedNotesCount] = useState<number | null>(
        null,
    );
    const [loadedInterviewsCount, setLoadedInterviewsCount] = useState<
        number | null
    >(null);
    const applicationId = application?.id ?? null;
    const activeDrawerKey =
        isOpen && applicationId !== null ? applicationId : null;
    const lastActiveDrawerKeyRef = useRef<number | null>(activeDrawerKey);

    if (lastActiveDrawerKeyRef.current !== activeDrawerKey) {
        lastActiveDrawerKeyRef.current = activeDrawerKey;
        if (activeTab !== "details") {
            setActiveTab("details");
        }
        if (loadedNotesCount !== null) {
            setLoadedNotesCount(null);
        }
        if (loadedInterviewsCount !== null) {
            setLoadedInterviewsCount(null);
        }
    }

    const notesCount =
        typeof notesCountProp === "number" ? notesCountProp : loadedNotesCount;
    const interviewsCount =
        typeof interviewsCountProp === "number"
            ? interviewsCountProp
            : loadedInterviewsCount;
    // Mount while drawer is open so notes/interviews counts load eagerly; tabpanels remain hidden when inactive.
    const shouldMountNotesPanel = activeDrawerKey !== null && applicationId !== null;
    const shouldMountInterviewsPanel =
        activeDrawerKey !== null && applicationId !== null;

    if (!application) {
        return null;
    }

    const position = application.position.trim() || "Untitled position";
    const companyName =
        company?.name?.trim() ||
        application.company?.name?.trim() ||
        "Unknown company";
    const companyLocation = company?.location?.trim() || EMPTY_VALUE;
    const jobLocation = application.location?.trim() || EMPTY_VALUE;
    const jobUrl = getSafeJobUrl(application.jobUrl);

    const tabDefinitions = DETAIL_TABS.map((tab) => ({
        ...tab,
        tabId: `${tabsId}-${tab.id}-tab`,
        panelId: `${tabsId}-${tab.id}-panel`,
    }));
    const notesBadge = getCountBadge(notesCount, "note", "notes");
    const interviewsBadge = getCountBadge(
        interviewsCount,
        "interview",
        "interviews",
    );

    function selectTab(tab: ApplicationDetailTab): void {
        setActiveTab(tab);
        tabRefs.current[tab]?.focus();
    }

    function handleTabKeyDown(
        event: KeyboardEvent<HTMLDivElement>,
    ): void {
        if (
            event.altKey ||
            event.ctrlKey ||
            event.metaKey ||
            event.shiftKey
        ) {
            return;
        }

        const currentIndex = DETAIL_TABS.findIndex(
            (tab) => tab.id === activeTab,
        );

        let nextTab: ApplicationDetailTab;

        if (event.key === "ArrowRight") {
            nextTab =
                DETAIL_TABS[(currentIndex + 1) % DETAIL_TABS.length]?.id ??
                "details";
        } else if (event.key === "ArrowLeft") {
            nextTab =
                DETAIL_TABS[
                    (currentIndex - 1 + DETAIL_TABS.length) %
                        DETAIL_TABS.length
                ]?.id ?? "details";
        } else if (event.key === "Home") {
            nextTab = "details";
        } else if (event.key === "End") {
            nextTab = "interviews";
        } else {
            return;
        }

        event.preventDefault();
        selectTab(nextTab);
    }

    function getTabBadge(tab: ApplicationDetailTab): CountBadge | null {
        if (tab === "notes") {
            return notesBadge;
        }

        if (tab === "interviews") {
            return interviewsBadge;
        }

        return null;
    }

    return (
        <ApplicationOverlay
            isOpen={isOpen}
            onClose={onClose}
            variant="drawer"
            ariaLabel={`Application details for ${position} at ${companyName}`}
            getRestoreFocusTarget={getRestoreFocusTarget}
        >
            <div className="application-detail-drawer">
                <header className="application-detail-drawer-header">
                    <div className="application-detail-drawer-heading">
                        <p className="application-detail-drawer-eyebrow">
                            Application details
                        </p>
                        <h2 className="application-detail-drawer-title">
                            {position}
                        </h2>
                        <p className="application-detail-drawer-company">
                            {companyName}
                        </p>
                    </div>

                    <div className="application-detail-drawer-badge">
                        <ApplicationStatusBadge status={application.status} />
                    </div>
                </header>

                <div
                    className="application-detail-drawer-tabs"
                    role="tablist"
                    aria-label="Application detail sections"
                    onKeyDown={handleTabKeyDown}
                >
                    {tabDefinitions.map((tab) => {
                        const badge = getTabBadge(tab.id);

                        return (
                            <button
                                key={tab.id}
                                ref={(element) => {
                                    tabRefs.current[tab.id] = element;
                                }}
                                type="button"
                                id={tab.tabId}
                                className="application-detail-drawer-tab"
                                role="tab"
                                aria-selected={activeTab === tab.id}
                                aria-controls={tab.panelId}
                                aria-label={
                                    badge
                                        ? `${tab.label}, ${badge.label}`
                                        : tab.label
                                }
                                tabIndex={activeTab === tab.id ? 0 : -1}
                                onClick={() => selectTab(tab.id)}
                            >
                                <span className="application-detail-drawer-tab-label">
                                    {tab.label}
                                </span>
                                {badge && (
                                    <span
                                        className="application-detail-drawer-tab-count"
                                        aria-hidden="true"
                                    >
                                        {badge.display}
                                    </span>
                                )}
                            </button>
                        );
                    })}
                </div>

                <div
                    className="application-detail-drawer-panels"
                    tabIndex={0}
                >
                    {tabDefinitions.map((tab) => (
                        <section
                            key={tab.id}
                            id={tab.panelId}
                            className={`application-detail-drawer-tabpanel application-detail-drawer-tabpanel-${tab.id}`}
                            role="tabpanel"
                            aria-labelledby={tab.tabId}
                            hidden={activeTab !== tab.id}
                            tabIndex={-1}
                        >
                            {tab.id === "details" ? (
                                <div className="application-detail-drawer-body">
                                    <section
                                        className="application-detail-drawer-section"
                                        aria-labelledby={`${sectionId}-job`}
                                    >
                                        <h3
                                            id={`${sectionId}-job`}
                                            className="application-detail-drawer-section-title"
                                        >
                                            Job information
                                        </h3>

                                        <dl className="application-detail-drawer-list">
                                            <div className="application-detail-drawer-item">
                                                <dt>Job type</dt>
                                                <dd>{getJobTypeLabel(application.jobType)}</dd>
                                            </div>

                                            <div className="application-detail-drawer-item">
                                                <dt>Job location</dt>
                                                <dd>{jobLocation}</dd>
                                            </div>

                                            <div className="application-detail-drawer-item">
                                                <dt>Job posting</dt>
                                                <dd>
                                                    {jobUrl ? (
                                                        <a
                                                            className="application-detail-drawer-link"
                                                            href={jobUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            title={jobUrl}
                                                            aria-label={`View job posting for ${position} at ${companyName} (opens in new tab)`}
                                                        >
                                                            {jobUrl}
                                                            <span
                                                                className="application-detail-drawer-link-icon"
                                                                aria-hidden="true"
                                                            >
                                                                ↗
                                                            </span>
                                                        </a>
                                                    ) : (
                                                        EMPTY_VALUE
                                                    )}
                                                </dd>
                                            </div>
                                        </dl>
                                    </section>

                                    <section
                                        className="application-detail-drawer-section"
                                        aria-labelledby={`${sectionId}-company`}
                                    >
                                        <h3
                                            id={`${sectionId}-company`}
                                            className="application-detail-drawer-section-title"
                                        >
                                            Company information
                                        </h3>

                                        <dl className="application-detail-drawer-list">
                                            <div className="application-detail-drawer-item">
                                                <dt>Company name</dt>
                                                <dd>{companyName}</dd>
                                            </div>

                                            <div className="application-detail-drawer-item">
                                                <dt>Company location</dt>
                                                <dd>{companyLocation}</dd>
                                            </div>
                                        </dl>
                                    </section>

                                    <section
                                        className="application-detail-drawer-section"
                                        aria-labelledby={`${sectionId}-compensation`}
                                    >
                                        <h3
                                            id={`${sectionId}-compensation`}
                                            className="application-detail-drawer-section-title"
                                        >
                                            Compensation
                                        </h3>

                                        <dl className="application-detail-drawer-list">
                                            <div className="application-detail-drawer-item">
                                                <dt>Salary range</dt>
                                                <dd className="application-detail-drawer-compensation">
                                                    {formatCompensation(
                                                        application.salaryMin,
                                                        application.salaryMax,
                                                    )}
                                                </dd>
                                            </div>
                                        </dl>
                                    </section>

                                    <section
                                        className="application-detail-drawer-section"
                                        aria-labelledby={`${sectionId}-timeline`}
                                    >
                                        <h3
                                            id={`${sectionId}-timeline`}
                                            className="application-detail-drawer-section-title"
                                        >
                                            Timeline
                                        </h3>

                                        <dl className="application-detail-drawer-list">
                                            <div className="application-detail-drawer-item">
                                                <dt>Applied</dt>
                                                <dd>
                                                    {formatApplicationDate(
                                                        application.appliedAt,
                                                    )}
                                                </dd>
                                            </div>

                                            <div className="application-detail-drawer-item">
                                                <dt>Created</dt>
                                                <dd>
                                                    {formatApplicationDate(
                                                        application.createdAt,
                                                    )}
                                                </dd>
                                            </div>

                                            <div className="application-detail-drawer-item">
                                                <dt>Last updated</dt>
                                                <dd>
                                                    {formatApplicationDate(
                                                        application.updatedAt,
                                                    )}
                                                </dd>
                                            </div>
                                        </dl>
                                    </section>
                                </div>
                            ) : tab.id === "notes" ? (
                                shouldMountNotesPanel ? (
                                    <ApplicationNotesPanel
                                        key={applicationId}
                                        token={token}
                                        applicationId={applicationId}
                                        onCountChange={setLoadedNotesCount}
                                    />
                                ) : null
                            ) : shouldMountInterviewsPanel ? (
                                <ApplicationInterviewsPanel
                                    key={applicationId}
                                    token={token}
                                    applicationId={applicationId}
                                    onCountChange={setLoadedInterviewsCount}
                                />
                            ) : (
                                <p className="application-detail-drawer-placeholder">
                                    Interviews content will appear here.
                                </p>
                            )}
                        </section>
                    ))}
                </div>

                <footer className="application-detail-drawer-actions">
                    <button
                        type="button"
                        className="application-detail-drawer-button application-detail-drawer-button-danger"
                        onClick={() => onDelete(application)}
                    >
                        <DeleteIcon />
                        <span>Delete application</span>
                    </button>

                    <button
                        type="button"
                        className="application-detail-drawer-button application-detail-drawer-button-primary"
                        onClick={() => onEdit(application)}
                    >
                        <EditIcon />
                        <span>Edit application</span>
                    </button>
                </footer>
            </div>
        </ApplicationOverlay>
    );
}
