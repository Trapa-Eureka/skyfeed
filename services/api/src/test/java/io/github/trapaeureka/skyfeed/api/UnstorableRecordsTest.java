package io.github.trapaeureka.skyfeed.api;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.github.trapaeureka.skyfeed.api.config.UnstorableRecords;
import java.sql.SQLException;
import java.time.DateTimeException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

class UnstorableRecordsTest {

    private static Exception wrapped(String sqlState) {
        return new RuntimeException("listener failed", new RuntimeException(new SQLException("x", sqlState)));
    }

    @Test
    @DisplayName("R-API-06 a value or a row the database refuses is permanent")
    void permanent() {
        for (String state : new String[] {"22021", "22023", "22008", "23502", "54000"}) {
            assertTrue(UnstorableRecords.isPermanent(wrapped(state)), state);
        }
        assertTrue(UnstorableRecords.isPermanent(new RuntimeException(new DateTimeException("out of range"))));
    }

    @Test
    @DisplayName("R-API-06 an unavailable database, a broken schema and an unknown failure are tried again")
    void passing() {
        for (String state : new String[] {"08006", "08001", "40001", "40P01", "42P01", "53300", "57P01"}) {
            assertFalse(UnstorableRecords.isPermanent(wrapped(state)), state);
        }
        assertFalse(UnstorableRecords.isPermanent(wrapped(null)));
        assertFalse(UnstorableRecords.isPermanent(new IllegalStateException("something else")));
    }
}
