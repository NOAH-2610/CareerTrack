import type { Request, Response } from "express";
import { InterviewType, type Prisma } from "@prisma/client";
import prisma from "../lib/prisma";
import {
    isPlainObject,
    parseStrictPositiveInt4String,
    validateHttpHttpsUrl,
    validateStringField,
} from "../utils/validation";

function parsePathId(
    value: string | string[] | undefined,
    fieldName: string,
): number | null {
    if (typeof value !== "string") {
        return null;
    }

    const result = parseStrictPositiveInt4String(value, fieldName);
    return result.ok ? result.value : null;
}

const ISO_DATE_TIME_WITH_TIMEZONE =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function getSingleQueryString(
    value: unknown,
    fieldName: "from" | "to" | "limit"
): { provided: false } | { provided: true; value: string } | { error: string } {
    if (value === undefined) {
        return { provided: false };
    }

    if (Array.isArray(value)) {
        return { error: `${fieldName} must be provided only once.` };
    }

    if (typeof value !== "string") {
        return { error: `${fieldName} must be a string.` };
    }

    return { provided: true, value };
}

function parseIsoDateTimeQuery(
    value: string,
    fieldName: "from" | "to"
): { date: Date } | { error: string } {
    const trimmed = value.trim();

    if (trimmed.length === 0 || !ISO_DATE_TIME_WITH_TIMEZONE.test(trimmed)) {
        return {
            error: `${fieldName} must be a valid ISO date-time with a timezone.`,
        };
    }

    const date = new Date(trimmed);

    if (!Number.isFinite(date.getTime())) {
        return {
            error: `${fieldName} must be a valid ISO date-time with a timezone.`,
        };
    }

    return { date };
}

function parseLimitQuery(
    value: unknown,
    options: { defaultValue?: number; max: number }
): { provided: false; limit?: number } | { provided: true; limit: number } | { error: string } {
    const raw = getSingleQueryString(value, "limit");

    if ("error" in raw) {
        return { error: raw.error };
    }

    if (!raw.provided) {
        if (options.defaultValue === undefined) {
            return { provided: false };
        }

        return { provided: true, limit: options.defaultValue };
    }

    const trimmed = raw.value.trim();

    if (!/^\d+$/.test(trimmed)) {
        return {
            error: `limit must be an integer between 1 and ${options.max}.`,
        };
    }

    const limit = Number(trimmed);

    if (!Number.isSafeInteger(limit) || limit < 1 || limit > options.max) {
        return {
            error: `limit must be an integer between 1 and ${options.max}.`,
        };
    }

    return { provided: true, limit };
}

function parseScheduledAtRangeQuery(query: Request["query"]):
    | { scheduledAt?: Prisma.DateTimeFilter }
    | { error: string } {
    const fromRaw = getSingleQueryString(query.from, "from");
    if ("error" in fromRaw) {
        return { error: fromRaw.error };
    }

    const toRaw = getSingleQueryString(query.to, "to");
    if ("error" in toRaw) {
        return { error: toRaw.error };
    }

    let fromDate: Date | undefined;
    let toDate: Date | undefined;

    if (fromRaw.provided) {
        const parsed = parseIsoDateTimeQuery(fromRaw.value, "from");
        if ("error" in parsed) {
            return { error: parsed.error };
        }
        fromDate = parsed.date;
    }

    if (toRaw.provided) {
        const parsed = parseIsoDateTimeQuery(toRaw.value, "to");
        if ("error" in parsed) {
            return { error: parsed.error };
        }
        toDate = parsed.date;
    }

    if (fromDate && toDate && fromDate.getTime() > toDate.getTime()) {
        return { error: "from must be less than or equal to to." };
    }

    if (!fromDate && !toDate) {
        return {};
    }

    return {
        scheduledAt: {
            ...(fromDate ? { gte: fromDate } : {}),
            ...(toDate ? { lte: toDate } : {}),
        },
    };
}


export const createInterview = async (
    req: Request,
    res: Response
): Promise<void> => {
    try {
        const userId = req.authenticatedUserId;

        // Check authentication.
        if (!userId) {
            res.status(401).json({ message: "Authentication required" });
            return;
        }

        // Validate the application ID.
        const applicationId = parsePathId(
            req.params.applicationId,
            "applicationId",
        );

        if (applicationId === null) {
            res.status(400).json({ message: "Invalid application ID" });
            return;
        }

        // Validate the request body.
        if (!isPlainObject(req.body)) {
            res.status(400).json({
                message: "Request body must be an object",
            });
            return;
        }

        // Reject fields that clients are not allowed to set.
        const allowedFields = [
            "type",
            "scheduledAt",
            "location",
            "meetingUrl",
            "notes",
        ];

        const unsupportedFields = Object.keys(req.body).filter(
            (field) => !allowedFields.includes(field)
        );

        if (unsupportedFields.length > 0) {
            res.status(400).json({
                message: "Unsupported field(s)",
                fields: unsupportedFields,
            });
            return;
        }

        const { type, scheduledAt, location, meetingUrl, notes } = req.body;

        // Validate interview type.
        if (
            typeof type !== "string" ||
            !Object.values(InterviewType).includes(type as InterviewType)
        ) {
            res.status(400).json({
                message: "Invalid interview type",
                allowedTypes: Object.values(InterviewType),
            });
            return;
        }

        const interviewType = type as InterviewType;

        // Validate the scheduled date and time.
        if (
            typeof scheduledAt !== "string" ||
            scheduledAt.trim().length === 0 ||
            !Number.isFinite(Date.parse(scheduledAt))
        ) {
            res.status(400).json({
                message: "scheduledAt must be a valid date and time",
            });
            return;
        }

        const scheduledDate = new Date(scheduledAt);

        // Require an ISO-style date-time containing a timezone.
        if (
            !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
                scheduledAt
            )
        ) {
            res.status(400).json({
                message:
                    "scheduledAt must be an ISO date-time with a timezone",
            });
            return;
        }

        // Validate optional location.
        if (
            location !== undefined &&
            location !== null &&
            typeof location !== "string"
        ) {
            res.status(400).json({
                message: "location must be a string or null",
            });
            return;
        }

        const locationResult = validateStringField(location, {
            fieldName: "location",
            required: false,
            allowNull: true,
            trim: true,
            emptyAs: "null",
            maxLength: 500,
        });

        if (!locationResult.ok) {
            res.status(400).json({
                message: "location must not exceed 500 characters",
            });
            return;
        }

        const normalizedLocation = locationResult.value ?? null;

        // Validate optional meeting URL.
        if (
            meetingUrl !== undefined &&
            meetingUrl !== null &&
            typeof meetingUrl !== "string"
        ) {
            res.status(400).json({
                message: "meetingUrl must be a string or null",
            });
            return;
        }

        const meetingUrlResult = validateHttpHttpsUrl(meetingUrl, {
            fieldName: "meetingUrl",
            required: false,
            allowNull: true,
            trim: true,
            emptyAs: "null",
        });

        if (!meetingUrlResult.ok) {
            res.status(400).json({
                message:
                    meetingUrlResult.error ===
                    "meetingUrl must use HTTP or HTTPS."
                        ? "meetingUrl must use HTTP or HTTPS"
                        : "meetingUrl must be a valid URL",
            });
            return;
        }

        const normalizedMeetingUrl = meetingUrlResult.value ?? null;

        // Validate optional interview notes.
        if (
            notes !== undefined &&
            notes !== null &&
            typeof notes !== "string"
        ) {
            res.status(400).json({
                message: "notes must be a string or null",
            });
            return;
        }

        const notesResult = validateStringField(notes, {
            fieldName: "notes",
            required: false,
            allowNull: true,
            trim: false,
            maxLength: 10000,
        });

        if (!notesResult.ok) {
            res.status(400).json({
                message: "notes must not exceed 10000 characters",
            });
            return;
        }

        const normalizedNotes = notesResult.value ?? null;

        // Confirm that the parent application belongs to this user.
        const application = await prisma.application.findFirst({
            where: {
                id: applicationId,
                userId,
            },
            select: {
                id: true,
            },
        });

        if (!application) {
            res.status(404).json({
                message: "Application not found",
            });
            return;
        }

        // Create the interview.
        const interview = await prisma.interview.create({
            data: {
                applicationId: application.id,
                type: interviewType,
                scheduledAt: scheduledDate,
                location: normalizedLocation,
                meetingUrl: normalizedMeetingUrl,
                notes: normalizedNotes,
            },
        });

        res.status(201).json({
            message: "Interview created successfully",
            interview,
        });
    } catch (error) {
        console.error("Create interview error:", error);

        res.status(500).json({
            message: "Internal server error",
        });
    }
};

export const getInterviews = async (
    req: Request,
    res: Response
): Promise<void> => {
    try {
        const userId = req.authenticatedUserId;

        // 1. Verify authentication
        if (!userId) {
            res.status(401).json({ message: "Authentication required" });
            return;
        }

        // 2. Validate application ID
        const applicationId = parsePathId(
            req.params.applicationId,
            "applicationId",
        );

        if (applicationId === null) {
            res.status(400).json({ message: "Invalid application ID" });
            return;
        }

        const range = parseScheduledAtRangeQuery(req.query);
        if ("error" in range) {
            res.status(400).json({ message: range.error });
            return;
        }

        const limitResult = parseLimitQuery(req.query.limit, { max: 50 });
        if ("error" in limitResult) {
            res.status(400).json({ message: limitResult.error });
            return;
        }

        // 3. Verify application ownership
        const application = await prisma.application.findFirst({
            where: {
                id: applicationId,
                userId,
            },
            select: {
                id: true,
            },
        });

        if (!application) {
            res.status(404).json({ message: "Application not found" });
            return;
        }

        // 4. Retrieve interviews belonging to this application
        const interviews = await prisma.interview.findMany({
            where: {
                applicationId: application.id,
                ...(range.scheduledAt ? { scheduledAt: range.scheduledAt } : {}),
            },
            orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
            ...(limitResult.provided ? { take: limitResult.limit } : {}),
        });

        // 5. Return the result
        res.status(200).json({
            message: "Interviews retrieved successfully",
            count: interviews.length,
            interviews,
        });
    } catch (error) {
        console.error("Get interviews error:", error);

        res.status(500).json({
            message: "Internal server error",
        });
    }
};

export const getInterviewById = async (
    req: Request,
    res: Response
): Promise<void> => {
    try {
        const userId = req.authenticatedUserId;

        // 1. Verify authentication
        if (!userId) {
            res.status(401).json({ message: "Authentication required" });
            return;
        }

        // 2. Validate application ID
        const applicationId = parsePathId(
            req.params.applicationId,
            "applicationId",
        );

        if (applicationId === null) {
            res.status(400).json({ message: "Invalid application ID" });
            return;
        }

        // 3. Validate interview ID
        const interviewId = parsePathId(
            req.params.interviewId,
            "interviewId",
        );

        if (interviewId === null) {
            res.status(400).json({ message: "Invalid interview ID" });
            return;
        }

        // 4. Verify application ownership
        const application = await prisma.application.findFirst({
            where: {
                id: applicationId,
                userId,
            },
            select: {
                id: true,
            },
        });

        if (!application) {
            res.status(404).json({ message: "Application not found" });
            return;
        }

        // 5. Find the interview within this application
        const interview = await prisma.interview.findFirst({
            where: {
                id: interviewId,
                applicationId: application.id,
            },
        });

        if (!interview) {
            res.status(404).json({ message: "Interview not found" });
            return;
        }

        // 6. Return the interview
        res.status(200).json({
            message: "Interview retrieved successfully",
            interview,
        });
    } catch (error) {
        console.error("Get interview error:", error);

        res.status(500).json({
            message: "Internal server error",
        });
    }
};

export const updateInterview = async (
    req: Request,
    res: Response
): Promise<void> => {
    try {
        const userId = req.authenticatedUserId;

        // 1. Verify authentication
        if (!userId) {
            res.status(401).json({ message: "Authentication required" });
            return;
        }

        // 2. Validate IDs
        const applicationId = parsePathId(
            req.params.applicationId,
            "applicationId",
        );

        if (applicationId === null) {
            res.status(400).json({ message: "Invalid application ID" });
            return;
        }

        const interviewId = parsePathId(
            req.params.interviewId,
            "interviewId",
        );

        if (interviewId === null) {
            res.status(400).json({ message: "Invalid interview ID" });
            return;
        }

        // 3. Validate the request body
        if (!isPlainObject(req.body)) {
            res.status(400).json({ message: "Request body must be an object" });
            return;
        }

        const allowedFields = [
            "type",
            "scheduledAt",
            "location",
            "meetingUrl",
            "notes",
        ];

        const unsupportedFields = Object.keys(req.body).filter(
            (field) => !allowedFields.includes(field)
        );

        if (unsupportedFields.length > 0) {
            res.status(400).json({
                message: "Unsupported field(s)",
                fields: unsupportedFields,
            });
            return;
        }

        if (Object.keys(req.body).length === 0) {
            res.status(400).json({
                message: "At least one field must be provided",
            });
            return;
        }

        // 4. Verify application ownership
        const application = await prisma.application.findFirst({
            where: {
                id: applicationId,
                userId,
            },
            select: {
                id: true,
            },
        });

        if (!application) {
            res.status(404).json({ message: "Application not found" });
            return;
        }

        // 5. Verify the interview belongs to this application
        const existingInterview = await prisma.interview.findFirst({
            where: {
                id: interviewId,
                applicationId: application.id,
            },
            select: {
                id: true,
            },
        });

        if (!existingInterview) {
            res.status(404).json({ message: "Interview not found" });
            return;
        }

        // 6. Validate and prepare the supplied fields
        const data: {
            type?: InterviewType;
            scheduledAt?: Date;
            location?: string | null;
            meetingUrl?: string | null;
            notes?: string | null;
        } = {};

        if (Object.hasOwn(req.body, "type")) {
            const { type } = req.body;

            if (
                typeof type !== "string" ||
                !Object.values(InterviewType).includes(type as InterviewType)
            ) {
                res.status(400).json({
                    message: "Invalid interview type",
                    allowedTypes: Object.values(InterviewType),
                });
                return;
            }

            data.type = type as InterviewType;
        }

        if (Object.hasOwn(req.body, "scheduledAt")) {
            const { scheduledAt } = req.body;

            if (
                typeof scheduledAt !== "string" ||
                scheduledAt.trim().length === 0 ||
                !Number.isFinite(Date.parse(scheduledAt)) ||
                !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(
                    scheduledAt
                )
            ) {
                res.status(400).json({
                    message: "scheduledAt must be a valid ISO date-time with a timezone",
                });
                return;
            }

            data.scheduledAt = new Date(scheduledAt);
        }

        if (Object.hasOwn(req.body, "location")) {
            const { location } = req.body;

            if (
                location !== null &&
                typeof location !== "string"
            ) {
                res.status(400).json({
                    message: "location must be a string or null",
                });
                return;
            }

            const locationResult = validateStringField(location, {
                fieldName: "location",
                required: false,
                allowNull: true,
                trim: true,
                emptyAs: "null",
                maxLength: 500,
            });

            if (!locationResult.ok) {
                res.status(400).json({
                    message: "location must not exceed 500 characters",
                });
                return;
            }

            data.location = locationResult.value ?? null;
        }

        if (Object.hasOwn(req.body, "meetingUrl")) {
            const { meetingUrl } = req.body;

            if (
                meetingUrl !== null &&
                typeof meetingUrl !== "string"
            ) {
                res.status(400).json({
                    message: "meetingUrl must be a string or null",
                });
                return;
            }

            const meetingUrlResult = validateHttpHttpsUrl(meetingUrl, {
                fieldName: "meetingUrl",
                required: false,
                allowNull: true,
                trim: true,
                emptyAs: "null",
            });

            if (!meetingUrlResult.ok) {
                res.status(400).json({
                    message:
                        meetingUrlResult.error ===
                        "meetingUrl must use HTTP or HTTPS."
                            ? "meetingUrl must use HTTP or HTTPS"
                            : "meetingUrl must be a valid URL",
                });
                return;
            }

            data.meetingUrl = meetingUrlResult.value ?? null;
        }

        if (Object.hasOwn(req.body, "notes")) {
            const { notes } = req.body;

            if (notes !== null && typeof notes !== "string") {
                res.status(400).json({
                    message: "notes must be a string or null",
                });
                return;
            }

            const notesResult = validateStringField(notes, {
                fieldName: "notes",
                required: false,
                allowNull: true,
                trim: false,
                maxLength: 10000,
            });

            if (!notesResult.ok) {
                res.status(400).json({
                    message: "notes must not exceed 10000 characters",
                });
                return;
            }

            data.notes = notesResult.value ?? null;
        }

        // 7. Update the interview
        const interview = await prisma.interview.update({
            where: {
                id: existingInterview.id,
            },
            data,
        });

        res.status(200).json({
            message: "Interview updated successfully",
            interview,
        });
    } catch (error) {
        console.error("Update interview error:", error);

        res.status(500).json({
            message: "Internal server error",
        });
    }
};

export const deleteInterview = async (
    req: Request,
    res: Response
): Promise<void> => {
    try {
        const userId = req.authenticatedUserId;

        // 1. Verify authentication
        if (!userId) {
            res.status(401).json({ message: "Authentication required" });
            return;
        }

        // 2. Validate application ID
        const applicationId = parsePathId(
            req.params.applicationId,
            "applicationId",
        );

        if (applicationId === null) {
            res.status(400).json({ message: "Invalid application ID" });
            return;
        }

        // 3. Validate interview ID
        const interviewId = parsePathId(
            req.params.interviewId,
            "interviewId",
        );

        if (interviewId === null) {
            res.status(400).json({ message: "Invalid interview ID" });
            return;
        }

        // 4. Verify application ownership
        const application = await prisma.application.findFirst({
            where: {
                id: applicationId,
                userId,
            },
            select: {
                id: true,
            },
        });

        if (!application) {
            res.status(404).json({ message: "Application not found" });
            return;
        }

        // 5. Verify that the interview belongs to this application
        const existingInterview = await prisma.interview.findFirst({
            where: {
                id: interviewId,
                applicationId: application.id,
            },
            select: {
                id: true,
            },
        });

        if (!existingInterview) {
            res.status(404).json({ message: "Interview not found" });
            return;
        }

        // 6. Delete the interview
        await prisma.interview.delete({
            where: {
                id: existingInterview.id,
            },
        });

        // 7. Return the response
        res.status(200).json({
            message: "Interview deleted successfully",
        });
    } catch (error) {
        console.error("Delete interview error:", error);

        res.status(500).json({
            message: "Internal server error",
        });
    }
};

export const getInterviewCollection = async (
    req: Request,
    res: Response
): Promise<void> => {
    try {
        const userId = req.authenticatedUserId;

        if (!userId) {
            res.status(401).json({ message: "Authentication required" });
            return;
        }

        const range = parseScheduledAtRangeQuery(req.query);
        if ("error" in range) {
            res.status(400).json({ message: range.error });
            return;
        }

        const limitResult = parseLimitQuery(req.query.limit, {
            defaultValue: 20,
            max: 50,
        });
        if ("error" in limitResult) {
            res.status(400).json({ message: limitResult.error });
            return;
        }

        const interviews = await prisma.interview.findMany({
            where: {
                application: {
                    userId,
                },
                ...(range.scheduledAt ? { scheduledAt: range.scheduledAt } : {}),
            },
            orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
            take: limitResult.limit,
            select: {
                id: true,
                applicationId: true,
                type: true,
                scheduledAt: true,
                location: true,
                meetingUrl: true,
                application: {
                    select: {
                        id: true,
                        position: true,
                        company: {
                            select: {
                                name: true,
                            },
                        },
                    },
                },
            },
        });

        res.status(200).json({
            message: "Interviews retrieved successfully",
            count: interviews.length,
            interviews,
        });
    } catch (error) {
        console.error("Get interview collection error:", error);

        res.status(500).json({
            message: "Internal server error",
        });
    }
};
