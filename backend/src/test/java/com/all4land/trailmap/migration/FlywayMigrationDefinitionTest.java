package com.all4land.trailmap.migration;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

class FlywayMigrationDefinitionTest {

    @Test
    void 병합된_마이그레이션은_버전_중복_없이_순서대로_존재한다() throws IOException {
        var migrations = new PathMatchingResourcePatternResolver()
                .getResources("classpath*:db/migration/V*__*.sql");
        assertThat(migrations)
                .extracting(resource -> resource.getFilename().split("__", 2)[0])
                .containsExactlyInAnyOrder("V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9", "V10", "V11", "V12", "V13", "V14", "V15", "V16", "V17", "V18", "V19", "V20", "V21", "V22");
    }

    private static final String[] CORE_TABLES = {
            "data_source",
            "app_user",
            "saved_course",
            "mountain",
            "course",
            "course_analysis",
            "facility",
            "hike_schedule",
            "hike_record",
            "mountain_review",
            "course_review",
            "user_spot",
            "spot_review",
            "facility_report",
            "photo"
    };

    @Test
    void 첫_마이그레이션은_PostGIS_확장을_활성화한다() throws IOException {
        String migration = readMigration("db/migration/V1__enable_postgis.sql");

        assertThat(migration).containsIgnoringCase("CREATE EXTENSION IF NOT EXISTS postgis");
    }

    @Test
    void 두_번째_마이그레이션은_모든_핵심_테이블을_생성한다() throws IOException {
        String migration = readMigration("db/migration/V2__create_core_schema.sql");

        for (String table : CORE_TABLES) {
            assertThat(migration).containsPattern("(?im)^CREATE TABLE\\s+" + table + "\\s*\\(");
        }
    }

    @Test
    void 익명_사용자는_닉네임만_선택적으로_저장한다() throws IOException {
        String migration = readMigration("db/migration/V2__create_core_schema.sql");
        String appUserDefinition = migration.substring(
                migration.indexOf("CREATE TABLE app_user"),
                migration.indexOf("CREATE TABLE mountain")
        );

        assertThat(appUserDefinition)
                .contains("nickname VARCHAR(100)")
                .doesNotContain("display_name", "auth_provider", "auth_subject", "deleted_at", "UNIQUE (nickname)");
    }

    @Test
    void 아홉_번째_마이그레이션은_레거시_사용자를_보존하며_이메일_인증과_세션을_추가한다() throws IOException {
        String migration = readMigration("db/migration/V9__add_email_authentication.sql");

        assertThat(migration)
                .contains("ADD COLUMN email VARCHAR(254)")
                .contains("ADD COLUMN password_hash VARCHAR(100)")
                .contains("CREATE UNIQUE INDEX uq_app_user_email_normalized")
                .containsPattern("(?im)^CREATE TABLE\\s+user_session\\s*\\(")
                .contains("token_hash VARCHAR(64) NOT NULL")
                .contains("ON DELETE CASCADE")
                .doesNotContain("DELETE FROM app_user", "UPDATE app_user");
    }

    @Test
    void 핵심_공간_인덱스와_부분_유일_인덱스를_정의한다() throws IOException {
        String migration = readMigration("db/migration/V2__create_core_schema.sql");

        assertThat(migration)
                .contains("USING GIST (mountain_display_location)")
                .contains("USING GIST (course_geometry)")
                .contains("CREATE UNIQUE INDEX uq_saved_course_active")
                .contains("CREATE UNIQUE INDEX uq_hike_schedule_day")
                .contains("CREATE UNIQUE INDEX uq_hike_record_active_user")
                .contains("CREATE UNIQUE INDEX uq_facility_report_active");
    }

    @Test
    void 세_번째_마이그레이션은_커뮤니티_후기와_스팟_구조를_확장한다() throws IOException {
        String migration = readMigration("db/migration/V3__support_community_reviews_and_spots.sql");

        assertThat(migration)
                .contains("ADD COLUMN hike_record_id BIGINT")
                .contains("CHECK (rating BETWEEN 1 AND 5)")
                .contains("CHECK (length(review_content) <= 1000)")
                .contains("'RESTROOM'")
                .contains("CHECK (num_nonnulls(spot_id, facility_id) = 1)")
                .containsPattern("(?im)^CREATE TABLE\\s+spot_vote\\s*\\(")
                .contains("CHECK (vote_type IN ('YES', 'NO'))")
                .contains("UNIQUE (user_id, spot_id)")
                .contains("UNIQUE (user_id, facility_id)");
    }

    @Test
    void 네_번째_마이그레이션은_등산_기록에_GPS_이동_경로를_추가한다() throws IOException {
        String migration = readMigration("db/migration/V4__add_hike_record_traveled_path.sql");

        assertThat(migration)
                .contains("ALTER TABLE hike_record")
                .contains("ADD COLUMN traveled_path geometry(LineString, 4326)")
                .contains("ST_NPoints(traveled_path) >= 2");
    }

    @Test
    void 다섯_번째_마이그레이션은_산행과_대상별_중복_후기를_막는다() throws IOException {
        String migration = readMigration("db/migration/V5__prevent_duplicate_community_reviews.sql");

        assertThat(migration)
                .contains("row_number() OVER")
                .contains("UPDATE mountain_review review")
                .contains("UPDATE course_review review")
                .contains("UPDATE spot_review review")
                .contains("ranked.duplicate_rank > 1")
                .contains("ON mountain_review (hike_record_id, mountain_id)")
                .contains("ON course_review (hike_record_id, course_id)")
                .contains("ON spot_review (hike_record_id, spot_id)")
                .contains("ON spot_review (hike_record_id, facility_id)")
                .contains("WHERE deleted_at IS NULL AND hike_record_id IS NOT NULL");
    }

    private String readMigration(String path) throws IOException {
        try (var inputStream = getClass().getClassLoader().getResourceAsStream(path)) {
            assertThat(inputStream).as("migration resource %s", path).isNotNull();
            return new String(inputStream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @Test
    void 일곱_번째_마이그레이션은_후보_경로_출처와_검증_상태를_보관한다() throws IOException {
        assertThat(readMigration("db/migration/V7__add_course_route_catalog.sql"))
                .contains("CREATE TABLE course_route_dataset", "CREATE TABLE course_route_metadata",
                        "file_hash VARCHAR(64)", "validation_status VARCHAR(100)",
                        "UNIQUE (dataset_key, source_record_id)", "UNIQUE (dataset_key, route_order)")
                .doesNotContain("UPDATE course", "DELETE FROM", "ALTER TABLE course_analysis");
    }

    @Test
    void 열네_번째_마이그레이션은_사진_촬영환경과_기상관측소를_추가한다() throws IOException {
        assertThat(readMigration("db/migration/V14__add_photo_environment.sql"))
                .contains("CREATE TABLE weather_station")
                .contains("ADD COLUMN captured_at TIMESTAMPTZ")
                .contains("ADD COLUMN weather_code VARCHAR(30)")
                .contains("fk_photo_weather_station")
                .contains("chk_photo_capture_metadata");
    }

    @Test
    void 열다섯_번째_마이그레이션은_환경정보를_후기_단위로_이동한다() throws IOException {
        assertThat(readMigration("db/migration/V15__move_environment_to_review.sql"))
                .contains("CREATE TABLE review_environment")
                .contains("CHECK (num_nonnulls(mountain_review_id, course_review_id, spot_review_id) = 1)")
                .contains("'PHOTO_EXIF', 'HIKE_MIDPOINT'")
                .contains("DROP COLUMN captured_at")
                .contains("DROP COLUMN weather_code");
    }

    @Test
    void 열여섯_번째_마이그레이션은_ASOS를_산에_연결하고_관측소_테이블을_제거한다() throws IOException {
        assertThat(readMigration("db/migration/V16__simplify_review_weather.sql"))
                .contains("ADD COLUMN asos_station_id INTEGER")
                .contains("ADD COLUMN weather_status VARCHAR(20)")
                .contains("DROP COLUMN weather_observed_at")
                .contains("DROP COLUMN weather_station_id")
                .contains("DROP TABLE weather_station");
    }

    @Test
    void 열일곱_번째_마이그레이션은_북한산과_도봉산을_서울_ASOS에_연결한다() throws IOException {
        assertThat(readMigration("db/migration/V17__assign_asos_stations.sql"))
                .contains("SET asos_station_id = 108")
                .contains("WHERE source_record_id IN ('bukhansan', 'dobongsan')");
    }

    @Test
    void 열여덟_번째_마이그레이션은_잘못_분류된_안개를_재조회_대상으로_변경한다() throws IOException {
        assertThat(readMigration("db/migration/V18__retry_fog_weather.sql"))
                .contains("SET weather_status = 'FAILED'")
                .contains("WHERE weather_code = 'FOG'");
    }

    @Test
    void 열아홉_번째_마이그레이션은_등산_기록의_마지막_위치_시각을_추가한다() throws IOException {
        assertThat(readMigration("db/migration/V19__add_hike_record_last_position_time.sql"))
                .contains("ALTER TABLE hike_record")
                .contains("ADD COLUMN last_position_recorded_at TIMESTAMPTZ");
    }

    @Test
    void 스물한_번째_마이그레이션은_날씨_코드가_없는_후기를_재조회_대상으로_변경한다() throws IOException {
        assertThat(readMigration("db/migration/V21__retry_unclassified_review_weather.sql"))
                .contains("SET weather_status = 'FAILED'")
                .contains("WHERE weather_status = 'SUCCESS'")
                .contains("AND weather_code IS NULL");
    }

    @Test
    void 스물두_번째_마이그레이션은_쓰지_않는_시설_제보_테이블을_삭제한다() throws IOException {
        assertThat(readMigration("db/migration/V22__drop_unused_facility_report.sql"))
                .contains("DROP TABLE IF EXISTS facility_report");
    }
}
