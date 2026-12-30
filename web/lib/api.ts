/**
 * @file api.ts
 * @description Centralized API helper and service definitions for Sahay+.
 * Provides a set of typed fetch wrappers for all application endpoints,
 * organizing requests by feature area (Auth, Medications, Timeline, etc.).
 */

import { authFetch } from "./auth-fetch";
import type { Lang } from "./language";
import type { Draft } from "./prescription";

const BASE = "/api";

/**
 * Generic internal helper to handle API requests.
 * Handles base URL concatenation, default headers, and basic error handling.
 *
 * @template T The expected return type of the API response.
 * @param {string} endpoint - The API endpoint path (relative to BASE).
 * @param {RequestInit} [options] - Optional fetch configuration (method, body, headers, etc.).
 * @returns {Promise<T>} A promise that resolves to the parsed JSON response.
 * @throws {Error} Throws an error if the response is not 'ok', including the API error message if available.
 */
async function request<T>(
    endpoint: string,
    options?: RequestInit
): Promise<T> {
    const headers = new Headers(options?.headers);
    // A form sets its own, with the boundary in it
    if (options?.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
        headers.set("Content-Type", "application/json");
    }
    const res = await authFetch(`${BASE}${endpoint}`, { ...options, headers });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "API request failed");
    return json;
}

/**
 * The main API service object containing all endpoints used by the application.
 * Organized into logical modules for easier discovery and maintenance.
 */
export const api = {
    /** Authentication. Signing in itself goes straight to Supabase Auth. */
    auth: {
        /**
         * Creates an account (email + password).  Sign in afterwards with
         * supabase.auth.signInWithPassword from lib/supabase-client.
         */
        register: (data: { email: string; password: string; name: string; role: "caregiver" | "care_receiver" }) =>
            request<{ user: any }>("/auth/register", { method: "POST", body: JSON.stringify(data) }),

        /** The signed-in user's profile and every care circle they belong to. */
        me: () => request<{ user: any; circles: CircleSummary[]; calls?: boolean }>("/auth/me"),

        /** The language this person reads messages in. */
        setLanguage: (language: Lang) =>
            request<{ user: any }>("/auth/me", { method: "PATCH", body: JSON.stringify({ language }) }),

        /** The number for backup calls, typed twice; empty means no calls. */
        setPhone: (phone: string, phone_again = "") =>
            request<{ user: { phone: string | null } }>("/auth/me", { method: "PATCH", body: JSON.stringify({ phone, phone_again }) }),

        /** Agrees to the text of this version (lib/consent.ts). */
        consent: (consent: number, language: Lang) =>
            request<{ user: any }>("/auth/me", { method: "PATCH", body: JSON.stringify({ consent, language }) }),

        /** Emails a link for choosing a new password. */
        forgotPassword: (email: string) =>
            request<{ ok: true }>("/auth/password", { method: "POST", body: JSON.stringify({ email }) }),

        /** Everything Sahay+ keeps about you. */
        exportData: () => request<Record<string, unknown>>("/auth/export"),

        /** Deletes the account for good. */
        deleteAccount: (password: string) =>
            request<{ ok: true }>("/auth/me", { method: "DELETE", body: JSON.stringify({ password }) }),
    },

    /** Care codes (care receivers). */
    careCode: {
        /** Replace the care code with a new one; the old one stops working. */
        regenerate: () =>
            request<{ care_code: string }>("/care-code/regenerate", { method: "POST" }),
    },

    /** Care circles and their care teams. */
    careRelationships: {
        /** Every circle the signed-in user belongs to. */
        list: () => request<{ circles: CircleSummary[] }>("/care-relationships"),

        /** One circle, with the receiver, primary caregiver and your access level. */
        get: (id: string) =>
            request<{
                relationship: any;
                access: "receiver" | "primary" | "member";
                care_receiver: { id: string; name: string; nickname: string | null; care_code: string | null } | null;
                primary_caregiver: { id: string; name: string } | null;
            }>(`/care-relationships/${id}`),

        update: (id: string, data: { caregiver_status?: string; away_until?: string | null; independent_times?: string[] }) =>
            request<{ relationship: any }>(`/care-relationships/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

        /** Caregiver enters a care code. Returns status "active" or "pending". */
        link: (careCode: string) =>
            request<{
                status: "active" | "pending";
                access: "primary" | "member";
                relationship_id: string;
                care_receiver: { id: string; name: string };
                message?: string;
            }>("/care-relationships/link", { method: "POST", body: JSON.stringify({ care_code: careCode }) }),

        /** The care team of a circle. */
        members: (id: string) =>
            request<{ members: CareTeamMember[] }>(`/care-relationships/${id}/members`),

        /** Primary only: approve a pending caregiver. */
        approveMember: (id: string, userId: string) =>
            request<{ message: string }>(`/care-relationships/${id}/members/${userId}`, {
                method: "PATCH",
                body: JSON.stringify({ action: "approve" }),
            }),

        /** Primary only: hand the primary role to another active caregiver. */
        makePrimary: (id: string, userId: string) =>
            request<{ message: string }>(`/care-relationships/${id}/members/${userId}`, {
                method: "PATCH",
                body: JSON.stringify({ action: "make_primary" }),
            }),

        /** Remove a caregiver (primary), decline a request (primary), or leave (yourself). */
        removeMember: (id: string, userId: string) =>
            request<{ message: string }>(`/care-relationships/${id}/members/${userId}`, { method: "DELETE" }),
    },

    /**
     * Medication management services.
     */
    medications: {
        /**
         * Lists medications, optionally filtered by care relationship.
         * @param {string} [careRelationshipId] - Filter by relationship ID.
         * @returns {Promise<{ medications: any[] }>} List of medications.
         */
        list: (careRelationshipId?: string) =>
            request<{ medications: any[] }>(`/medications${careRelationshipId ? `?care_relationship_id=${careRelationshipId}` : ""}`),

        /**
         * Retrieves a specific medication's details.
         * @param {string} id - The medication ID.
         * @returns {Promise<{ medication: any }>} Medication details.
         */
        get: (id: string) =>
            request<{ medication: any }>(`/medications/${id}`),

        /**
         * Adds a new medication to the tracking list.
         * @param {Object} data - Medication details.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @param {string} data.name - Medication name.
         * @param {string} data.dosage - Dosage information.
         * @param {string[]} data.times - The planned times of a day, "HH:MM".
         * @param {number[]} [data.weekdays] - 1 (Monday) to 7 (Sunday); empty means every day.
         * @param {number} [data.stock] - How many tablets (or ml, puffs) are left.
         * @param {number} [data.per_dose] - How many of those make one dose.
         * @param {string} [data.notes] - Additional notes.
         * @param {string} [data.simple_explanation] - Simplified version for the receiver.
         * @param {string} [data.pharmacist_note] - Notes from the pharmacist.
         * @returns {Promise<{ medication: any }>} The created medication.
         */
        create: (data: {
            care_relationship_id: string; name: string; dosage: string;
            times: string[]; weekdays?: number[]; start_date?: string | null; end_date?: string | null;
            stock?: number | string | null; per_dose?: number | string;
            notes?: string; simple_explanation?: string; pharmacist_note?: string;
        }) =>
            request<{ medication: any }>("/medications", { method: "POST", body: JSON.stringify(data) }),

        /** Whether prescriptions can be read here. */
        canScan: () => request<{ ready: boolean }>("/medications/scan"),

        /** Reads a photo of a prescription. Nothing is saved. */
        scan: (careRelationshipId: string, photo: Blob) => {
            const form = new FormData();
            form.append("care_relationship_id", careRelationshipId);
            form.append("photo", photo, "page.jpg");
            return request<{ medicines: Draft[] }>("/medications/scan", { method: "POST", body: form });
        },

        /**
         * Updates medication details.
         * @param {string} id - The medication ID.
         * @param {Record<string, any>} data - Fields to update.
         * @returns {Promise<{ medication: any }>} The updated medication.
         */
        update: (id: string, data: Record<string, any>) =>
            request<{ medication: any }>(`/medications/${id}`, { method: "PATCH", body: JSON.stringify(data) }),

        /**
         * Deletes a medication from the system.
         * @param {string} id - The medication ID.
         * @returns {Promise<{ message: string }>} Success message.
         */
        remove: (id: string) =>
            request<{ message: string }>(`/medications/${id}`, { method: "DELETE" }),

        /**
         * Marks one dose as taken.
         * @param {string} id - The medication ID.
         * @param {Object} [dose] - The planned dose; without it, the one closest to now.
         * @returns {Promise<{ log: any }>} The medication log entry.
         */
        take: (id: string, dose?: { date: string; time: string }) =>
            request<{ log: any }>(`/medications/${id}/take`, { method: "POST", body: JSON.stringify({ date: dose?.date, time: dose?.time }) }),

        /**
         * Marks one dose as skipped.
         * @param {string} id - The medication ID.
         * @param {Object} [dose] - The planned dose; without it, the one closest to now.
         * @param {string} [note] - Reason for skipping.
         * @returns {Promise<{ log: any }>} The medication log entry.
         */
        skip: (id: string, dose?: { date: string; time: string }, note?: string) =>
            request<{ log: any }>(`/medications/${id}/skip`, { method: "POST", body: JSON.stringify({ note, date: dose?.date, time: dose?.time }) }),
    },

    /**
     * Timeline services for tracking events over time.
     */
    timeline: {
        /**
         * Lists timeline events for a care relationship.
         * @param {string} careRelationshipId - The relationship ID.
         * @param {number} [limit=50] - Maximum number of events to return.
         * @param {number} [offset=0] - Pagination offset.
         * @returns {Promise<{ events: any[]; total: number }>} Paginated list of events.
         */
        list: (careRelationshipId: string, limit = 50, offset = 0) =>
            request<{ events: any[]; total: number }>(`/timeline?care_relationship_id=${careRelationshipId}&limit=${limit}&offset=${offset}`),

        /**
         * Creates a new timeline event persisted directly in the database.
         */
        create: (data: {
            care_relationship_id: string;
            type: string;
            note?: string;
            medication_id?: string;
        }) =>
            request<{ event: any }>("/timeline", { method: "POST", body: JSON.stringify(data) }),

        /**
         * Updates a timeline event (e.g. resolving a help request).
         */
        resolve: (id?: string, note?: string, careRelationshipId?: string) =>
            request<{ event: any }>("/timeline", {
                method: "PATCH",
                body: JSON.stringify({ id, note: note || "resolved", care_relationship_id: careRelationshipId }),
            }),
    },

    /**
     * Note services for care-related documentation.
     */
    notes: {
        /**
         * Lists all notes, optionally filtered by care relationship.
         * @param {string} [careRelationshipId] - Filter by relationship ID.
         * @returns {Promise<{ notes: any[] }>} List of notes.
         */
        list: (careRelationshipId?: string) =>
            request<{ notes: any[] }>(`/notes${careRelationshipId ? `?care_relationship_id=${careRelationshipId}` : ""}`),

        /**
         * Creates a new note linked to a specific entity.
         * @param {Object} data - Note details.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @param {string} data.text - Note content.
         * @param {string} data.linked_type - Type of linked entity (e.g., 'medication').
         * @param {string} data.created_by - User ID of the author.
         * @param {string} [data.linked_medication_id] - ID of linked medication.
         * @param {string} [data.linked_date] - ID of linked date.
         * @returns {Promise<{ note: any }>} The created note.
         */
        create: (data: {
            care_relationship_id: string; text: string; linked_type: string;
            linked_medication_id?: string; linked_date?: string;
        }) =>
            request<{ note: any }>("/notes", { method: "POST", body: JSON.stringify(data) }),

        /**
         * Deletes a note by its ID.
         * @param {string} id - The note ID.
         * @returns {Promise<{ message: string }>} Success message.
         */
        remove: (id: string) =>
            request<{ message: string }>(`/notes/${id}`, { method: "DELETE" }),
    },

    /**
     * Wellness tracking services.
     */
    wellness: {
        /**
         * Lists wellness entries, optionally filtered by care relationship.
         * @param {string} [careRelationshipId] - Filter by relationship ID.
         * @returns {Promise<{ entries: any[] }>} List of wellness entries.
         */
        list: (careRelationshipId?: string) =>
            request<{ entries: any[] }>(`/wellness${careRelationshipId ? `?care_relationship_id=${careRelationshipId}` : ""}`),

        /**
         * Logs a new wellness entry.
         * @param {Object} data - Wellness data.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @param {string} data.user_id - ID of the user logging the entry.
         * @param {string} data.level - Wellness level.
         * @param {string} [data.note] - Optional descriptive note.
         * @returns {Promise<{ entry: any }>} The created entry.
         */
        log: (data: { care_relationship_id: string; level: string; note?: string }) =>
            request<{ entry: any }>("/wellness", { method: "POST", body: JSON.stringify(data) }),
    },

    /**
     * Daily Closure services for finalizing a day's care.
     */
    day: {
        /**
         * Closes today. The server counts the doses.
         * @param {Object} data - Closure details.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @returns {Promise<{ closure: any }>} The closure record.
         */
        close: (data: { care_relationship_id: string }) =>
            request<{ closure: any }>("/day/close", { method: "POST", body: JSON.stringify(data) }),

        /**
         * Retrieves the history of daily closures for a relationship.
         * @param {string} careRelationshipId - The relationship ID.
         * @returns {Promise<{ closures: any[] }>} List of past closures.
         */
        history: (careRelationshipId: string) =>
            request<{ closures: any[] }>(`/day/history?care_relationship_id=${careRelationshipId}`),
    },

    /**
     * Messaging services for communication between caregivers and receivers.
     */
    messages: {
        /**
         * Lists messages for a care relationship.
         * @param {string} careRelationshipId - The relationship ID.
         * @param {number} [limit=50] - Pagination limit.
         * @param {number} [offset=0] - Pagination offset.
         * @returns {Promise<{ messages: any[]; total: number }>} Paginated messages.
         */
        list: (careRelationshipId: string, limit = 50, offset = 0) =>
            request<{ messages: any[]; total: number }>(`/messages?care_relationship_id=${careRelationshipId}&limit=${limit}&offset=${offset}`),

        /**
         * Sends a new message.
         * @param {Object} data - Message details.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @param {string} data.from_user_id - ID of the sender.
         * @param {string} data.text - Message content.
         * @returns {Promise<{ data: any }>} The sent message.
         */
        send: (data: { care_relationship_id: string; text: string }) =>
            request<{ data: any }>("/messages", { method: "POST", body: JSON.stringify(data) }),

        /**
         * Marks a specific message as read.
         * @param {string} id - The message ID.
         * @returns {Promise<{ data: any }>} Updated message.
         */
        markRead: (id: string) =>
            request<{ data: any }>(`/messages/${id}/read`, { method: "PATCH" }),
    },

    /**
     * Emergency Contact services.
     */
    emergencyContacts: {
        /**
         * Lists emergency contacts for a care relationship.
         * @param {string} careRelationshipId - The relationship ID.
         * @returns {Promise<{ contacts: any[] }>} List of contacts.
         */
        list: (careRelationshipId: string) =>
            request<{ contacts: any[] }>(`/emergency-contacts?care_relationship_id=${careRelationshipId}`),

        /**
         * Adds a new emergency contact.
         * @param {Object} data - Contact details.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @param {string} data.name - Contact name.
         * @param {string} data.phone - Contact phone number.
         * @param {string} [data.relationship] - Relation to the care receiver.
         * @param {boolean} [data.is_primary] - Whether this is the primary contact.
         * @returns {Promise<{ contact: any }>} The created contact.
         */
        create: (data: { care_relationship_id: string; name: string; phone: string; relationship?: string; is_primary?: boolean }) =>
            request<{ contact: any }>("/emergency-contacts", { method: "POST", body: JSON.stringify(data) }),

        /**
         * Deletes an emergency contact.
         * @param {string} id - The contact ID.
         * @returns {Promise<{ message: string }>} Success message.
         */
        remove: (id: string) =>
            request<{ message: string }>(`/emergency-contacts/${id}`, { method: "DELETE" }),
    },

    /**
     * Handover services for transferring care responsibilities.
     */
    handover: {
        /**
         * Starts a care handover period.
         * @param {Object} data - Handover details.
         * @param {string} data.care_relationship_id - Associated relationship ID.
         * @param {string} data.from_caregiver_id - ID of the outgoing caregiver.
         * @param {string} data.to_person_name - Name of the person taking over.
         * @param {string} [data.start_date] - Start date of handover.
         * @param {string} [data.end_date] - End date of handover.
         * @returns {Promise<{ handover: any }>} The created handover.
         */
        start: (data: {
            care_relationship_id: string; to_person_name: string;
            start_date?: string; end_date?: string;
        }) =>
            request<{ handover: any }>("/handover/start", { method: "POST", body: JSON.stringify(data) }),

        /**
         * Ends a care handover period.
         * @param {string} handoverId - The handover ID.
         * @returns {Promise<{ handover: any }>} The completed handover.
         */
        end: (handoverId: string) =>
            request<{ handover: any }>("/handover/end", { method: "POST", body: JSON.stringify({ handover_id: handoverId }) }),

        /**
         * Retrieves the currently active handover for a relationship.
         * @param {string} careRelationshipId - The relationship ID.
         * @returns {Promise<{ handover: any | null }>} The current handover or null.
         */
        current: (careRelationshipId: string) =>
            request<{ handover: any | null }>(`/handover/current?care_relationship_id=${careRelationshipId}`),
    },

    /** In-app notifications. */
    notifications: {
        /** The signed-in user's own notifications. */
        list: (limit = 50, offset = 0) =>
            request<{ notifications: any[]; total: number }>(`/notifications?limit=${limit}&offset=${offset}`),
    },
};

/** One care circle as returned by /api/auth/me and /api/care-relationships. */
export interface CircleSummary {
    id: string;
    access: "receiver" | "primary" | "member";
    status: "active" | "pending";
    care_receiver: { id: string; name: string; nickname: string | null };
    primary_caregiver_id: string | null;
}

/** One person in a circle's care team. */
export interface CareTeamMember {
    user_id: string;
    name: string;
    email?: string;
    member_role: "primary" | "member";
    status: "active" | "pending";
    joined_at: string;
}
