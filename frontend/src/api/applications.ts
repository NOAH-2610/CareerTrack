import { ApiError, apiRequest } from "./client";
import type {
    Application,
    ApplicationStatus,
    JobType,
    ApplicationPagination,
    ApplicationQueryParams,
} from "../types";

export interface ApplicationInput {
    companyId: number;
    position: string;
    jobType: JobType;
    jobUrl?: string | null;
    location?: string | null;
    salaryMin?: number | null;
    salaryMax?: number | null;
    status?: ApplicationStatus;
    appliedAt?: string | null;
}

export interface ApplicationListResponse {
    message: string;
    count: number;
    applications: Application[];
    pagination?: ApplicationPagination;
}

export interface ApplicationResponse {
    message: string;
    application: Application;
}

/**
 * Details of a blocked deletion (HTTP 409). Counts are null when the backend
 * did not provide a valid number for that record type.
 */
export interface ApplicationDeletionRestriction {
    message: string | null;
    notesCount: number | null;
    interviewCount: number | null;
}

function readRecordCount(value: unknown): number | null {
    return typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value >= 0
        ? value
        : null;
}

export function getApplicationDeletionRestriction(
    error: unknown,
): ApplicationDeletionRestriction | null {
    if (!(error instanceof ApiError) || error.status !== 409) {
        return null;
    }

    const data =
        typeof error.data === "object" && error.data !== null
            ? (error.data as Record<string, unknown>)
            : null;

    const message =
        typeof data?.message === "string" && data.message.trim()
            ? data.message
            : null;

    return {
        message,
        notesCount: readRecordCount(data?.notesCount),
        interviewCount: readRecordCount(data?.interviewCount),
    };
}

export function getApplications(
    token: string,
    params?: ApplicationQueryParams,
): Promise<ApplicationListResponse> {
    const queryParams = new URLSearchParams();

    if (params) {
        Object.entries(params).forEach(([key, value]) => {
            if (value !== undefined && value !== "") {
                queryParams.append(key, String(value));
            }
    });
    }

    const queryString = queryParams.toString();

    const endpoint = queryString
        ? `/applications?${queryString}`
        : "/applications";

    return apiRequest<ApplicationListResponse>(endpoint, {
        method: "GET",
        token,
    });
}   

export function getApplication(
    token: string,
    applicationId: number,
): Promise<ApplicationResponse> {
    return apiRequest<ApplicationResponse>(
        `/applications/${applicationId}`,
        {
            method: "GET",
            token,
        },
    );
}

export function createApplication(
    token: string,
    input: ApplicationInput,
): Promise<ApplicationResponse> {
    return apiRequest<ApplicationResponse>("/applications", {
        method: "POST",
        token,
        body: input,
    });
}

export function updateApplication(
    token: string,
    applicationId: number,
    input: Partial<ApplicationInput>,
): Promise<ApplicationResponse> {
    return apiRequest<ApplicationResponse>(
        `/applications/${applicationId}`,
        {
            method: "PATCH",
            token,
            body: input,
        },
    );
}

export function deleteApplication(
    token: string,
    applicationId: number,
): Promise<{ message: string }> {
    return apiRequest<{ message: string }>(
        `/applications/${applicationId}`,
        {
            method: "DELETE",
            token,
        },
    );
}