package io.github.trapaeureka.skyfeed.api.config;

import java.sql.SQLException;
import java.time.DateTimeException;

/** Tells a record the database will never take from a failure that may pass (R-API-06). */
public final class UnstorableRecords {

    private UnstorableRecords() {
    }

    /**
     * True if the failure comes from the content of the record: a value PostgreSQL refuses (SQLSTATE class 22,
     * data exception; class 23, constraint violation; 54000, too large for an index) or a time that cannot be
     * converted. Anything else, an unreachable database or a missing table included, may pass and is tried again.
     * A schema change that makes the database refuse good records with one of those states (a new column that is
     * required and has no default, say) would send them to the dead-letter topic too: kept, but not stored.
     */
    public static boolean isPermanent(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof DateTimeException || cause instanceof ArithmeticException) {
                return true;
            }
            if (cause instanceof SQLException sql && sql.getSQLState() != null) {
                String state = sql.getSQLState();
                return state.startsWith("22") || state.startsWith("23") || state.equals("54000");
            }
        }
        return false;
    }
}
