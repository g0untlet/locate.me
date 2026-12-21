//==============================================================================
// Copyright (c) 2026 g0untlet. All rights reserved.
//==============================================================================
package net.gauntlet.locate.me.security;

/**
 * Formats request-supplied values for log lines. User identifiers are
 * user-controlled — a login attempt may contain arbitrary characters — so line
 * breaks and tabs are replaced and the value is capped, keeping one request
 * from forging additional log lines or flooding the log.
 */
public final class LogValues {

    static final int MAX_LENGTH = 64;

    private LogValues() {
    }

    public static String safe(String value) {
        if (value == null) {
            return "null";
        }
        String sanitized = value.replace('\r', '?').replace('\n', '?').replace('\t', '?');
        return sanitized.length() <= MAX_LENGTH ? sanitized : sanitized.substring(0, MAX_LENGTH) + "…";
    }

    /**
     * Removes the opaque share token from a request path before logging. Share
     * links are bearer credentials: the token already appears in proxy access
     * logs, but application log lines must not carry it at any level.
     */
    public static String redactSharePath(String path) {
        if (path == null) {
            return "";
        }
        String prefix;
        if (path.startsWith("/api/s/")) {
            prefix = "/api/s/";
        } else if (path.startsWith("/s/")) {
            prefix = "/s/";
        } else {
            return path;
        }
        String rest = path.substring(prefix.length());
        int slash = rest.indexOf('/');
        String tail = slash < 0 ? "" : rest.substring(slash);
        return prefix.substring(0, prefix.length() - 1) + "/{token}" + tail;
    }
}
