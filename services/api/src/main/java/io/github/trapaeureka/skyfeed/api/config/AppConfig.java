package io.github.trapaeureka.skyfeed.api.config;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import io.swagger.v3.oas.models.OpenAPI;
import io.swagger.v3.oas.models.info.Info;
import org.apache.kafka.common.TopicPartition;
import org.apache.kafka.common.header.internals.RecordHeaders;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer.HeaderNames.HeadersToAdd;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.util.backoff.ExponentialBackOff;
import org.springframework.util.backoff.FixedBackOff;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
@EnableConfigurationProperties(SkyfeedProperties.class)
public class AppConfig {

    private static final Logger LOG = LoggerFactory.getLogger(AppConfig.class);

    @Bean
    Clock clock() {
        return Clock.systemUTC();
    }

    /**
     * When storing a record fails (for example the database is away), the same record is tried again, waiting
     * longer each time up to 10 seconds, for as long as it takes. Storing is idempotent, so a record that was in
     * fact stored before the failure does no harm when it is tried again.
     *
     * A record the database will never take (see {@link UnstorableRecords}) would hold up its partition for good.
     * It is tried once more and then copied, unchanged, to the dead-letter topic of its topic (R-API-06). If that
     * copy cannot be written, the record is not skipped: it is tried again.
     *
     * Records that are not a complete message (not JSON, fields missing) are not errors here: the listeners drop
     * and count them.
     */
    @Bean
    DefaultErrorHandler kafkaErrorHandler(KafkaTemplate<?, ?> kafka) {
        DeadLetterPublishingRecoverer deadLetters = new DeadLetterPublishingRecoverer(kafka, (record, failure) -> {
            String topic = deadLetterTopic(record.topic());
            LOG.error("The database refuses the record at {}-{} offset {}: copying it to {}",
                    record.topic(), record.partition(), record.offset(), topic, failure);
            // No partition: the key decides, as it did on the original topic.
            return new TopicPartition(topic, -1);
        });
        deadLetters.setHeadersFunction((record, failure) -> new RecordHeaders()
                .add("reason", "the database refuses the record".getBytes(StandardCharsets.UTF_8)));
        // The stack trace can make a large record too large to publish; the message of the failure is kept.
        deadLetters.excludeHeader(HeadersToAdd.EX_STACKTRACE);

        ExponentialBackOff backOff = new ExponentialBackOff(500, 2.0);
        backOff.setMaxInterval(10_000);
        DefaultErrorHandler handler = new DefaultErrorHandler(deadLetters, backOff);
        // One more try after a second, not zero: if the dead-letter copy fails too, this is the pace of the retries.
        handler.setBackOffFunction((record, failure) ->
                UnstorableRecords.isPermanent(failure) ? new FixedBackOff(1_000, 1) : null);
        return handler;
    }

    /** telemetry.v1 to telemetry.dlq.v1, adsb.state.v1 to adsb.state.dlq.v1. */
    static String deadLetterTopic(String topic) {
        return topic.replaceFirst("\\.v1$", ".dlq.v1");
    }

    @Bean
    OpenAPI openApi() {
        return new OpenAPI().info(new Info()
                .title("SkyFeed API")
                .version("v1")
                .description("Sensors with their telemetry, and aircraft with their tracks, as stored from the Kafka topics telemetry.v1 and adsb.state.v1."));
    }
}
