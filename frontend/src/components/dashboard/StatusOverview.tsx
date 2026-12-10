import { applicationStatusOptions } from "../applications/applicationUi";
import type { ApplicationStatusCounts } from "./applicationCounts";
import "./StatusOverview.css";

interface StatusOverviewProps {
    counts: ApplicationStatusCounts;
}

export default function StatusOverview({ counts }: StatusOverviewProps) {
    const total = Number.isFinite(counts.total) && counts.total > 0 ? counts.total : 0;

    const statusItems = applicationStatusOptions.map(({ value, label }) => {
        const count = Number.isFinite(counts[value]) && counts[value] > 0 ? counts[value] : 0;
        const percentage = total > 0 ? (count / total) * 100 : 0;

        return {
            value,
            label,
            count,
            percentage,
        };
    });

    const chartDescription = `Application status distribution. ${statusItems
        .map((item) => `${item.label}: ${item.count}`)
        .join(", ")}. Total applications: ${total}.`;

    return (
        <section
            className="status-overview"
            aria-labelledby="status-overview-heading"
        >
            <div className="status-overview-header">
                <h2 id="status-overview-heading">Application Status Overview</h2>
                <p className="status-overview-total">
                    <span className="status-overview-total-value">{total}</span> Total
                </p>
            </div>

            {total === 0 && (
                <p className="status-empty-message" role="status">
                    No applications tracked yet.
                </p>
            )}

            <div
                className="status-distribution-bar"
                role="img"
                aria-label={chartDescription}
            >
                {total > 0 ? (
                    statusItems.map((item) =>
                        item.count > 0 ? (
                            <div
                                key={item.value}
                                className={`status-distribution-segment status-${item.value.toLowerCase()}`}
                                style={{ width: `${item.percentage}%` }}
                                aria-hidden="true"
                                title={`${item.label}: ${item.count}`}
                            />
                        ) : null,
                    )
                ) : (
                    <div className="status-distribution-empty" aria-hidden="true" />
                )}
            </div>

            <ul className="status-legend" aria-label="Application status counts">
                {statusItems.map((item) => (
                    <li className="status-legend-item" key={item.value}>
                        <span
                            className={`status-legend-dot status-${item.value.toLowerCase()}`}
                            aria-hidden="true"
                        />
                        <span className="status-legend-label">{item.label}</span>
                        <span className="status-legend-count">{item.count}</span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
