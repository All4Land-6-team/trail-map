# Backend

Java 21, Spring Boot, PostgreSQL/PostGIS 기반 백엔드입니다.

## 실행

1. `src/main/resources/application-secret.properties` 파일을 로컬에서 만들고 DB/R2 값을 설정합니다.
2. PostgreSQL + PostGIS를 실행합니다.
3. Windows에서는 다음 명령으로 서버를 실행합니다.

```powershell
.\gradlew.bat bootRun
```

테스트와 빌드는 다음 명령으로 확인합니다.

```powershell
.\gradlew.bat test
.\gradlew.bat bootJar
```

로컬 DB 대신 Supabase 공용 개발 DB를 사용할 때는
[Supabase 공용 개발 DB](docs/supabase-database.md)의 Session pooler 설정과
검증 절차를 따릅니다. `application-secret.properties.example`에는 안전한
자리표시자만 있으며 실제 비밀번호는 커밋하지 않습니다.

## 개발용 시드 데이터

등산 일정 API를 화면과 함께 확인하려면 빈 개발 DB에 `docs/dev-seed-hike-courses.sql`을 실행합니다. 프론트 임시 코스 데이터와 같은 산 5개·코스 11개와 임시 사용자(1번)를 넣습니다. Flyway 마이그레이션이 아니므로 운영 DB에는 실행하지 않습니다.

```powershell
docker exec -i <PostGIS 컨테이너> psql -U postgres -d trail_map < docs/dev-seed-hike-courses.sql
```

### 북한산 추정 경계 (로컬 DB)

2026-10-28에 로컬 `trail_map` DB의 산 ID 2 (`Bukhansan (test)`) `mountain_boundary`에 북한산 **추정 경계**를 저장했다. 원본은 Git에서 제외된 `data/raw/knps/boundaries/portal-15017313/park-boundary.zip`의 `NPK_CD=L999M001S009` 공원경계버퍼다. 원본 EPSG:5179 도형을 3,000m 안쪽으로 축소한 뒤 EPSG:4326 MultiPolygon으로 저장했다. 현재 경계 면적은 약 88.87㎢이고 DB `data_source.source_id=41`에 이 변환을 기록했다.

**이 도형은 원래 공원 경계를 복원한 공식 경계가 아니다.** 버퍼를 안쪽으로 축소하면서 좁은 부분과 굴곡이 달라질 수 있다. 현재 로컬 DB에만 적용된 값이며 Flyway migration이나 다른 DB에는 반영되지 않는다. 2026-10-28에 기존 시설 104건을 한 차례 다시 판정해 안쪽 101건에 `mountain_id=2`, 바깥쪽 화장실 3건에 `mountain_id=NULL`을 저장했다. 이는 과거 DB 작업 기록이며 현재 적재기는 기존 시설을 재판정하지 않는다. 버퍼 없는 원본은 별도 검증이 필요하다.

## 코드 구조

- 공통 설정·응답·예외·감사 엔티티는 `global`에 둡니다.
- 실제 도메인 코드는 `domain/<도메인명>` 아래에 생성합니다.
- 각 도메인은 `entity`, `repository`, `service`, `controller`, `dto/request`, `dto/response`, `error`, `exception` 구조를 따릅니다.

## 데이터 접근

- 일반 CRUD는 Spring Data JPA를 사용합니다.
- 공간 데이터·대량·특수 SQL은 JdbcTemplate 또는 JDBC와 PostGIS SQL을 사용합니다.
- SQL은 Repository 계층에만 둡니다.
- Controller는 Repository를 직접 호출하지 않습니다.
- JPA와 JdbcTemplate을 함께 사용할 때 트랜잭션 경계는 Service 계층에 둡니다.
- `application-secret.properties`와 실제 비밀값은 커밋하지 않습니다.

## DB 변경

DB 스키마, PostGIS, Flyway migration 작업 시 `docs/migration.md`를 확인합니다.

## 코스 LineString 경로 (#95)

후보 GeoJSON 13개 적재 CLI, 산별 경로 목록 및 단일 코스 조회 API는
[코스 경로 문서](docs/course-routes.md)를 참고합니다. 후보 검증 상태를 보존하며,
고도·경사 분석 및 기존 코스 데이터는 변경하지 않습니다.

공식 시간·난이도와 출처를 보완하는 별도 JSON CLI 및 상세 화면 연동은
[공식 코스 안내 정보](docs/course-guides.md)를 참고합니다.

## 음식점 상세 보강 API (#200)

`GET /api/v1/courses/{courseId}/food-place-detail`은 프론트가 선택한
OpenStreetMap 음식점·카페의 이름과 좌표를 받아 카카오 장소 검색 결과와 코스
출발점 기준 길찾기 정보를 보강합니다. 도로명 주소·업종·전화번호·카카오맵 링크,
도보 시간·거리와 대중교통 시간·환승·요금을 가능한 범위에서 반환합니다.

실제 REST API 키는 `application-secret.properties`의
`kakao.map.rest-api-key` 또는 `KAKAO_REST_API_KEY` 환경 변수로만 주입합니다.
키가 없거나 개별 카카오 API가 실패해도 전체 요청을 실패시키지 않고 확인 가능한
정보만 반환하므로 프론트는 좌표 등 기존 OSM 정보를 대체 표시할 수 있습니다.

## Terrain-RGB 타일 API

북한산 Terrain-RGB 산출물은 프로젝트 루트의
`data/processed/dem/bukhansan/terrain`에 둡니다. 다른 경로를 사용하거나
프론트엔드에서 접근할 공개 주소가 달라지는 경우 다음 환경 변수를 설정합니다.

```text
TERRAIN_ROOT_PATH=/absolute/path/to/terrain
TERRAIN_TILES_URL=http://localhost:8080/api/v1/terrain/{z}/{x}/{y}.png
TERRAIN_CACHE_MAX_AGE=PT1H
```

- `GET /api/v1/terrain/tilejson`: TileJSON 메타데이터
- `GET /api/v1/terrain/source`: MapLibre `raster-dem` source 설정
- `GET /api/v1/terrain/{z}/{x}/{y}.png`: Terrain-RGB PNG 타일

로컬 기본값은 백엔드 `http://localhost:8080`과 프로젝트 루트의 Terrain
산출물 경로를 사용합니다. 타일 파일을 교체한 경우 메타데이터 캐시 갱신을 위해
백엔드를 다시 실행합니다.

## 등산 기록 API

로그인으로 발급한 `Authorization: Bearer {accessToken}` 헤더가 필요합니다. 상태는 `IN_PROGRESS`(등산 중) → `DESCENDING`(하산 중) → `COMPLETED`(완료) 순서로만 바뀝니다.

- `POST /api/v1/hike-records`: `{"scheduleId"}`로 오늘 일정의 등산을 시작합니다. 시작 시각과 그 시점의 코스 번호·버전·경로를 저장합니다. 오늘이 아닌 일정(`HIKE_409_2`), 이미 기록이 있는 일정(`HIKE_409_3`), 진행 중인 등산이 있을 때(`HIKE_409_4`)는 시작할 수 없습니다.
- `GET /api/v1/hike-records`: 종료한 기록 목록을 최근에 시작한 것부터 조회합니다(내 등산 기록 탭 REC-04). 일정 날짜, 산·코스 이름, 시작·종료 시각, 이동 거리, 소요 시간을 주고 이동 경로는 넣지 않습니다.
- `GET /api/v1/hike-records/active`: 진행 중인 기록을 조회합니다. 없으면 `data`가 `null`입니다.
- `GET /api/v1/hike-records/{hikeRecordId}`: 상태, 시작·종료 시각, 이동 거리, 소요 시간, 이동 경로 좌표(`[경도, 위도]` 목록)를 조회합니다.
- `POST /api/v1/hike-records/{hikeRecordId}/positions`: 기기가 모은 GPS 위치 묶음(`longitude`, `latitude`, `recordedAt`, `accuracyMeters`, 최대 500개)을 이동 경로(`traveled_path`, LineString)에 이어 붙이고 이동 거리를 갱신합니다. 측정 시각 순으로 정렬하고, 정확도가 50m보다 나쁜 위치와 직전 위치에서 5m 미만 움직인 위치는 뺍니다.
- `POST /api/v1/hike-records/{hikeRecordId}/descend`: 하산을 시작합니다.
- `POST /api/v1/hike-records/{hikeRecordId}/finish`: 등산을 종료하고 종료 시각, 소요 시간(종료-시작 경과 초), 최종 이동 거리를 저장합니다. 이미 종료된 기록이면 그 기록을 그대로 반환합니다. 종료 후 위치 전송·하산 요청은 `HIKE_409_5`입니다.

이동 거리는 경로 길이를 구면 거리(`geography`)로 계산하며, 위치를 한 번도 받지 않았으면 `null`입니다. 등산 종료는 진행 중 기록의 `hikeRecordId`로 `POST /api/v1/hike-records/{hikeRecordId}/finish`를 호출합니다.

### 배치 실행 이력 (#246)

날짜가 지난 진행 중 기록을 종료하는 배치(`hike-record-auto-finish`)는 매일 0시(Asia/Seoul)와 서버가 켜질 때 실행됩니다. 실행할 때마다 `batch_run_log`에 한 행을 남깁니다. 처리한 기록이 0건이어도, 실패해도 남습니다.

| 컬럼 | 내용 |
| --- | --- |
| `batch_name` | 배치 이름 |
| `trigger_type` | `SCHEDULED`(정해진 시각) · `STARTUP`(서버 시작) |
| `run_status` | `SUCCESS` · `FAILED` |
| `started_at`, `ended_at` | 시작·종료 시각 |
| `processed_count` | 처리 건수 (실패하면 NULL) |
| `error_message` | 실패 원인 (예외 종류와 메시지, 최대 1000자) |

이력 저장이 실패해도 배치는 그대로 끝나고 경고 로그만 남습니다. 새 배치는 `BatchRunRecorder.run(이름, 계기, 작업)`으로 감싸면 같은 방식으로 기록됩니다.

```sql
-- 최근 실행
SELECT trigger_type, run_status, started_at, processed_count, error_message
FROM batch_run_log WHERE batch_name = 'hike-record-auto-finish' ORDER BY started_at DESC LIMIT 20;

-- 날짜별 0시 실행 여부 (빠진 날짜가 있으면 그날은 예약 실행을 놓친 것)
SELECT (started_at AT TIME ZONE 'Asia/Seoul')::date AS run_date, count(*) AS runs,
       count(*) FILTER (WHERE run_status = 'FAILED') AS failed
FROM batch_run_log WHERE batch_name = 'hike-record-auto-finish' AND trigger_type = 'SCHEDULED'
GROUP BY 1 ORDER BY 1 DESC;
```

### 등산 담기 API

로그인한 계정에 담은 코스를 저장합니다(`saved_course`). 빼면 지우지 않고 `deleted_at`을 남기며, 같은 코스를 두 번 담을 수 없습니다.

- `GET /api/v1/saved-courses`: 내가 담은 코스(`courseId`, `mountainId`, 코스 경로 산 키 `mountainKey`, `savedAt`)를 담은 순서로 조회합니다.
- `PUT /api/v1/saved-courses/{courseId}`: 코스를 담습니다. 이미 담겨 있으면 그대로 돌려줍니다. 없는 코스는 `SAVED_404_2`입니다.
- `DELETE /api/v1/saved-courses/{courseId}`: 코스를 뺍니다. 담겨 있지 않아도 성공합니다.

등산 기록이 있는 일정은 수정(`PATCH /api/v1/hike-schedules/{scheduleId}`)·삭제(`DELETE`)할 수 없고, 같은 날짜 대체 등록(`replaceExisting=true`)으로도 지울 수 없습니다. 진행 중·하산 중 기록이면 `HIKE_409_6`, 종료한 기록이면 `HIKE_409_7`입니다. 기록과 일정의 코스·날짜가 어긋나거나 종료한 기록이 캘린더에서 사라지지 않게 하기 위해서입니다.

일정 조회(`GET /api/v1/hike-schedules`, `GET /api/v1/hike-schedules/{scheduleId}`)와 수정 응답에는 그 일정의 등산 기록 요약 `hikeRecord`(`hikeRecordId`, `status`, `startedAt`, `endedAt`, `traveledDistanceMeters`, `actualDurationSeconds`)가 들어갑니다. 아직 등산을 시작하지 않았거나 기록이 삭제됐으면 `null`입니다. 내 등산 캘린더는 이 값으로 완료한 등산(`COMPLETED`)과 끝내지 않은 등산(`IN_PROGRESS`·`DESCENDING`)을 표시하고, 기록 상세는 `hikeRecordId`로 `GET /api/v1/hike-records/{hikeRecordId}`를 호출합니다.

`GET /api/v1/hike-records/{hikeRecordId}/reviews`는 그 기록으로 작성한 후기를 산 후기, 코스 후기, 스팟 후기 순서로 반환합니다(`kind`: `MOUNTAIN`·`COURSE`·`SPOT`, 대상 이름, 산 평점, 내용, 사진 번호 `photoIds`). 산·코스 후기는 기록마다 하나만 쓸 수 있으므로 `mountainReviewed`·`courseReviewed`가 `true`면 후기 유형 선택에서 그 항목을 막습니다. 후기 작성은 커뮤니티 API가 맡고, 이 API는 후기 테이블을 읽기만 합니다. 다른 사용자의 기록은 `HIKE_404_4`입니다.

## 커뮤니티 API

### 코스별 사진 스팟 (#99)

`GET /api/v1/community/mountains/{mountainId}/courses/{courseId}/photo-spots`는 로그인 세션과 산·코스 ID를 받습니다.
`spot_course.user_spot_id → spot_course.course_id`가 요청 코스와 일치하는 `PHOTO_SPOT` 사용자 스팟만
반환합니다. 응답은 기존 스팟 목록 형식이며 API 유형은 `PHOTO_SPOT`, 대상 종류는
`USER_SPOT`입니다. 스팟 ID 오름차순으로 반환하고 삭제·숨김·등록 산행 미연결 스팟은 제외합니다.
거리 반경, 후기 작성자의 코스, 사진 유무, 현재 후기 작성 가능 기간은 목록 포함 조건이 아닙니다.
코스 연결은 `V13__link_spots_to_courses.sql`에서 생성한 `spot_course` 테이블에 저장합니다.

없는 코스는 기존 `COURSE_NOT_FOUND` 오류, 정상 빈 결과는 `data: []`입니다.
스팟 사진 API는 직접 사진과 활성 후기 사진을 반환하며 삭제된 후기의 사진은 제외합니다.
`CoursePhotoSpotServiceTest`, `CommunityQueryControllerTest`, `CommunityQueryApiIntegrationTest`에서
검증합니다. PostGIS 통합 테스트는 Docker가 있을 때만 실행합니다.

모든 커뮤니티 요청은 로그인으로 발급한 Bearer 세션 토큰이 필요합니다.

등산 종료 시 `POST /api/v1/hike-records/{hikeRecordId}/finish`를 호출해 진행 중 기록을 `COMPLETED`로 변경합니다. 이 기록이 아래 후기 작성 자격에 사용됩니다.

- `GET /api/v1/mountains`: 홈과 커뮤니티에서 공통으로 사용할 산과 지도 표시 좌표를 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/courses-list`: 산에 속한 코스, 거리, 경로 좌표와 후기 수를 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/spots`: 지도 영역의 공식 시설과 사용자 스팟을 함께 조회합니다. `west`, `south`, `east`, `north`가 필수이며 `type`으로 종류를 선택할 수 있습니다.
- `GET /api/v1/community/mountains/{mountainId}/spots/map`: 지도 이동 시 현재 화면 영역·유형 조건으로 전체 스팟의 마커 표시 필드만 조회합니다. 후기·사진 집계는 포함하지 않습니다.
- `GET /api/v1/courses/{courseId}/spots/map`: 코스에 연결된 공식 시설·사용자 스팟의 지도 마커를 조회합니다. `type`으로 종류를 선택할 수 있으며 지도 경계 좌표는 받지 않습니다. 후기·사진·투표 정보는 포함하지 않습니다.
- `GET /api/v1/courses/{courseId}/spots-list`: 같은 코스 연결·숨김 조건으로 공식 시설·사용자 스팟을 조회하고, 상세 목록에 필요한 경로까지 거리(공식 시설), 사진 수, 후기 수와 지도 좌표를 반환합니다.
- `GET /api/v1/community/mountains/{mountainId}/spots-list`: 선택한 산 전체의 공식 시설·사용자 스팟을 `size`(기본 20, 최대 20)개씩 조회합니다. 기본 정렬은 최신 후기가 등록된 순서이며, `type` 필터와 응답의 `nextCursor`를 다음 요청의 `cursor`에 전달합니다. 커서는 산·필터에 묶여 있어 다른 조건에 재사용할 수 없습니다.
- `GET /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/detail`: 스팟 상세·투표·후기·사진 집계와 최신 후기 3개·사진 첫 11개를 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/detail`: 산 후기 요약, 최신 후기 3개, 사진 첫 11개를 한 번에 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/courses/{courseId}/detail`: 코스 최신 후기 3개와 사진 첫 11개를 한 번에 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/reviews`: 산 후기를 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/courses/{courseId}/reviews`: 코스 후기를 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/reviews`: 스팟 후기를 조회합니다.

후기 목록은 `limit`(기본 20, 최대 100)과 `offset`(기본 0)으로 나눠 조회할 수 있습니다. 커뮤니티 화면은 상세 미리보기에서 최신 3개, 전체 후기 화면에서 20개씩 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/review-eligibility`: 산 후기 작성이 가능한 최근 산행을 조회합니다.
- `GET /api/v1/community/courses/{courseId}/review-eligibility`: 코스 후기 작성이 가능한 최근 산행을 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/review-eligibility`: 스팟 후기 작성이 가능한 최근 산행을 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/eligible-hikes`: 후기 대상과 무관하게 사용자 스팟 등록 등에 사용할 수 있는 최근 완료 산행을 조회합니다.
- `POST /api/v1/community/mountains/{mountainId}/reviews`: 산 후기와 1~5점 평점을 등록합니다.
- `POST /api/v1/community/courses/{courseId}/reviews`: 코스 후기를 등록합니다.
- `POST /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/reviews`: 공식 시설 또는 사용자 스팟 후기를 등록합니다. 완료 후 24시간 이내 산행뿐 아니라 본인의 진행 중·하산 중 산행 기록도 사용할 수 있습니다.
- `GET /api/v1/community/mountains/{mountainId}/spots/duplicates`: 좌표 기준 50m 이내 같은 유형의 공식 시설·사용자 스팟을 조회합니다.
- `POST /api/v1/community/mountains/{mountainId}/spots`: 사용자 스팟과 첫 후기를 한 트랜잭션으로 등록합니다. 재시도 중복 방지를 위한 `clientRequestId`와 후기 내용이 필요하며, 완료 후 24시간 이내 또는 본인의 진행 중·하산 중 산행 기록을 사용할 수 있습니다.
- `PUT /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/vote`: `YES` 또는 `NO` 평가를 등록하거나 변경합니다.
- `DELETE /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/vote`: 현재 사용자의 평가를 취소합니다.
- `POST /api/v1/community/photos/upload-url`: 본인이 작성한 후기 또는 사용자 스팟에 사진을 올릴 R2 presigned PUT URL을 발급합니다.
- `POST /api/v1/community/photos`: R2 업로드 완료 후 사진 메타데이터를 확정합니다.
- `GET /api/v1/community/mountains/{mountainId}/photos`: 산 후기 사진을 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/courses/{courseId}/photos`: 코스 후기 사진을 조회합니다.
- `GET /api/v1/community/mountains/{mountainId}/spots/{targetType}/{targetId}/photos`: 스팟 직접 사진과 후기 사진을 조회합니다.
- 사진 목록은 `limit`(최대 100)과 `offset`을 지정해 나눠 조회할 수 있습니다. 두 값을 생략하면 기존과 같이 전체를 반환합니다. 커뮤니티 사진첩은 10개씩 추가로 불러옵니다.
- `GET /api/v1/community/photos/{photoId}`: 사진 상세를 조회합니다.

지도·스팟 API의 `targetType`은 `FACILITY` 또는 `USER_SPOT`, 스팟 `type`은 `REST_AREA`, `DRINKING_FOUNTAIN`, `RESTROOM`, `PHOTO_SPOT`, `OTHER`를 사용합니다. 사진 업로드 API의 `targetType`은 `MOUNTAIN_REVIEW`, `COURSE_REVIEW`, `SPOT_REVIEW`, `USER_SPOT`을 사용합니다. 후기 목록은 `limit`(기본 20, 최대 100)과 `offset`(기본 0)을 지원합니다. `representativePhotoUrl`과 `photoUrls`는 비공개 R2 객체의 만료 가능한 조회 URL을 반환합니다.

후기와 사용자 스팟 등록에는 본인의 `COMPLETED` 산행 중 종료 후 24시간 이내인 `hikeRecordId`가 필요합니다. 후기는 같은 `hikeRecordId`와 같은 산·코스·사용자 스팟·공식 시설 대상에 한 번만 작성할 수 있으며, 다른 산행 기록이나 다른 대상에는 작성할 수 있습니다. 사용자 스팟 등록 시 50m 이내에 같은 유형의 후보가 있으면 `409`를 반환하며, 사용자가 별도 장소임을 확인한 뒤 `confirmDistinct=true`로 다시 요청할 수 있습니다. 사진 업로드는 R2 연동 API에서 별도로 처리합니다.

스팟 평가는 사용자와 대상별로 한 건만 유지됩니다. 사용자 스팟은 `NO` 평가가 3건 이상이면 `HIDDEN`으로 변경되어 지도와 중복 후보에서 제외되고, 평가 변경·취소로 3건 미만이 되면 `RECONFIRMATION_REQUIRED`로 다시 노출됩니다. 공식 시설은 평가 수만 집계하며 자동으로 숨기지 않습니다.

## 인증·사용자 프로필 API

- `POST /api/v1/auth/signup`: 닉네임(최대 12자), 이메일, 비밀번호(8~72자)로 가입하고 세션을 발급합니다.
- `POST /api/v1/auth/login`: 이메일과 비밀번호로 로그인하고 세션을 발급합니다.
- `GET /api/v1/auth/me`: 현재 로그인 사용자를 조회합니다.
- `POST /api/v1/auth/logout`: 현재 세션을 폐기합니다.

이메일은 공백 제거·소문자 정규화 후 중복을 막고, 비밀번호는 BCrypt 단방향 해시만 저장합니다. 세션 원문 토큰도 DB에 저장하지 않고 SHA-256 해시로 조회합니다.

요청의 Bearer 세션 사용자를 기준으로 닉네임을 조회하고 변경합니다.

- `GET /api/v1/users/me`: 현재 사용자의 닉네임을 조회합니다.
- `PATCH /api/v1/users/me`: `nickname`을 변경합니다. 최대 12자이며 빈 문자열은 DB에 `NULL`로 저장하고 `익명{userId}`로 응답합니다.

닉네임은 중복을 허용하며, 산·코스·스팟 후기와 사진 작성자 조회에 현재 `app_user.nickname`이 반영됩니다.

## 공식 시설 데이터

산 소속 판정이 완료된 JSON v2의 신규 시설만 적재한다. 기존 시설의 산 소속은 갱신하지 않는다. 판정과 코스 조회 조건은 [산 경계 문서](../docs/facility-mountain-boundary.md)를 참고한다.

화장실 시범 전처리·JDBC 적재·조회 API·검증 방법은 [시설 데이터 문서](../docs/facilities.md)를 참고합니다.

코스 주변 시설 조회 응답의 `photoCount`와 `reviewCount`는 DB에서 계산합니다. 활성 `spot_review`만 후기 수에 포함하고, 사진 수는 삭제되지 않은 시설 직접 사진과 활성 후기의 사진만 포함합니다. 삭제된 후기의 사진과 삭제된 사진은 제외합니다.

### 커뮤니티 사진 저장

R2 버킷은 비공개로 유지하고 클라이언트가 presigned PUT URL로 직접 업로드합니다. 파일은 JPEG, PNG, WebP만 허용하며 파일당 최대 5MB, 대상당 최대 3장입니다. 업로드 완료 후 확정 API가 R2 객체의 크기와 MIME을 확인한 뒤 `photo` 테이블에는 파일 메타데이터만 저장합니다. 공식 시설 사진은 시설에 직접 올리지 않고 본인이 작성한 스팟 후기에 연결합니다.

날씨·시간대의 기준 정보는 사진이 아니라 후기별 `review_environment`에 한 번 저장합니다. 후기 등록 시 첫 사진의 EXIF 촬영 시각이 있으면 그 시각을 사용하고, 없거나 글 후기라면 산행 시작·종료의 중간 시각을 사용합니다. 산·코스 후기는 해당 산행 경로의 중간 지점, 스팟 후기는 해당 공식 시설 또는 사용자 스팟 위치가 기준입니다. 기상청 500m 고해상도 격자자료의 기온·강수·시정·적설과 가장 가까운 ASOS 관측소의 운량·일기현상을 조합합니다. 후기·사진 화면은 모두 같은 후기 환경정보를 조회합니다.

현재 서비스 대상인 북한산과 도봉산은 공식 지점정보를 기준으로 가장 가까운 서울 ASOS 관측소(STN 108)를 `mountain.asos_station_id`에 저장합니다. 후기 날씨 조회는 저장된 지점번호를 사용하므로 서버 시작 시 지점정보 API를 다시 호출하지 않습니다.

후기 등록 트랜잭션에는 기상청 호출을 포함하지 않습니다. 기준 시각·좌표와 `PENDING` 상태를 먼저 저장하고, 커밋 후 500m 격자와 ASOS를 최대 3초 동안 병렬 조회해 `SUCCESS` 또는 `FAILED`로 갱신합니다. 서버를 다시 시작하면 `PENDING`·`FAILED` 후기 중 최대 100건을 재시도합니다. API 키 미설정이나 기상청 조회 실패는 서버 시작과 후기 등록을 막지 않습니다. 비밀 설정은 아래 환경 변수로 주입하고 실제 인증키는 커밋하지 않습니다.

```text
KMA_API_BASE_URL=https://apihub.kma.go.kr
KMA_API_AUTH_KEY=발급받은_APIHub_인증키
```

```text
community/mountain/{mountainId}/{reviewId}/{uuid}.{ext}
community/course/{courseId}/{reviewId}/{uuid}.{ext}
community/spot/user-spot/{spotId}/{uuid}.{ext}
community/spot/user-spot/{spotId}/{reviewId}/{uuid}.{ext}
community/spot/facility/{facilityId}/{reviewId}/{uuid}.{ext}
```

로컬 비밀 설정에는 `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_ENDPOINT`를 두고 필요하면 `R2_BUCKET_NAME`을 설정합니다. 기본 버킷명은 `trail-map`입니다.

## 공식 시설 공통 파이프라인 (#75)

화장실·쉼터·음수대의 한 번의 전처리, 출처별 JSON v2 적재, 산 소속 판정 및 실행·검증 방법은 [공통 시설 파이프라인](../docs/facility-pipeline.md)을 따른다. 개별 어댑터의 v1은 후보 검토용이며 직접 DB에 적재하지 않는다.

## 코스 분석 결과 적재·조회 (#84, #116, #119)

급경사 비율의 문서 버전·계산 기준과 공용 DB 반영 순서는
[급경사 분석 적용 절차](../docs/course-steep-analysis.md)를 참고합니다. v2 적재 전에
공용 DB를 사용하는 백엔드를 #132 코드로 갱신합니다.

#80·#132 Python 파이프라인이 만든 `schema_version=1·2` JSON을 검증하고, 기존
`course_analysis` 테이블에 요약과 분석 문서를 저장합니다. 차트용 샘플 테이블은
추가하지 않습니다. 기본 `database` 모드는 V10의 `analysis_document JSONB`에
상세 프로필·입력 지문·분석 설정·품질 사유까지 보관하므로, 같은 공용 DB를 쓰는
다른 백엔드에서도 로컬 프로필 파일 없이 조회할 수 있습니다. Python 입력 JSON은
수정하지 않으며 요약·프로필·비교 API의 주소와 응답 필드도 유지합니다.

### 분석 결과 적재

먼저 대상 DB의 현재 코스 ID·산 ID·버전·방향을 포함한 경로를 내보내고, DEM으로
분석 JSON을 생성합니다. 아래 `<DB코스ID>`는 실제 분석한 ID로 바꿉니다. 과거 로컬
시드용 `course-1-dev-assumed-m.json`을 공용 DB의 같은 번호 코스에 적재하지 않습니다.
단위를 가정할 때는 Python의 `--assume-elevation-unit m`을 사용합니다. 기존
`--elevation-unit m`은 확인한 단위를 호출자가 선언하는 옵션으로, 가정 표시를
대신하지 않습니다. 가정 결과의 `settings.elevation_unit_source=assumed`와
`ASSUMED_ELEVATION_UNIT` 및 수직 기준 미확인 사유는 그대로 보존하며
`AVAILABLE`로 승격하지 않습니다. 제공기관·URL을 모를 때도 DEM 파일과 보조
파일의 SHA-256 및 메타데이터로 출처 버전을 기록할 수 있습니다.

다음 명령은 백엔드 디렉터리에서 실행합니다. DB 비밀 설정은 기존
`application-secret.properties`를 사용합니다. 이 비밀 설정은 JAR에 포함되지 않으므로
CLI에는 외부 설정 파일을 명시합니다. `bootRun`에서는 기존 방식으로 읽습니다.

```powershell
.\gradlew.bat test bootJar
java -jar ".\build\libs\trail-map-backend-0.0.1-SNAPSHOT.jar" `
  "--spring.config.additional-location=file:C:/trail-map/backend/src/main/resources/application-secret.properties" `
  "--spring.main.web-application-type=none" `
  "--course-analysis.storage=database" `
  "--course-analysis.import.enabled=true" `
  "--course-analysis.import.file=C:\trail-map\data\processed\course-analysis\course-<DB코스ID>.json" `
  "--course-analysis.import.dem-source-name=북한산 DEM" `
  "--course-analysis.import.dem-provider=회사 제공(팀원 전달)"
```

적재 성공 시 `analysisId`, `demSourceId`, `inserted`를 기록하고 프로세스를
종료합니다. 공개 쓰기 API는 제공하지 않습니다. `dem-provider`는 선택 항목이며
확인되지 않은 기관명을 추측해서 기록하지 않습니다.

- 단위 가정은 밴드 단위가 없는 DEM의 `m` 또는 `ft`에만 허용합니다. 미확인 단위를
  임의로 확정하거나 품질 사유를 제거한 문서는 거절합니다. 가정 결과는 유효 샘플이
  있으면 `PARTIAL`, 전부 결측이면 `NO_DATA`이며 요약·프로필·비교 조회에 같은 설정과
  사유를 반환합니다. 이후 코스가 바뀌어 `OUTDATED`가 되어도 가정 기록은 유지합니다.
- 코스·산·버전·경로와 선택적 코스 출처 ID가 현재 DB와 일치해야 합니다.
- 경로 비교는 PostGIS GeoJSON 기본 소수 9자리 정밀도에서 방향·꼭짓점 순서를
  포함합니다. 동일 버전에서 경로가 바뀐 경우도 감지합니다.
- DEM 출처는 코스 출처와 별도로 `data_source`에 등록합니다. `source_format`은
  `GEOTIFF`, `source_version`은 DEM 내용·보조 파일 지문·메타데이터와 고도 단위·수직
  기준 해석의 해시입니다. 단위 출처 `assumed`도 구분하므로 나중에 같은 m 단위를
  확인하고 `caller_declaration`으로 재분석해도 새 출처 버전으로 보존합니다.
  미확인 결과를 덮어쓸 필요가 없습니다.
- `(course_id, course_version, dem_source_id, algorithm_version)`이 같은 결과는
  반복 적재해도 중복되지 않습니다. 실행 시각과 로컬 입력 경로만 달라진 경우도
  기존 결과를 재사용합니다. 설정·입력 지문·프로필·품질 등이 다르면 덮어쓰지
  않고 `ANALYSIS_409_2`로 거절합니다. 알고리즘/정책 변경에는 명시적인 버전 관리가 필요합니다.
- 입력은 최대 64 MiB, 샘플 설정과 실제 샘플 수는 최대 100,000개입니다.
  지원하지 않는 필드·스키마, 문자열/소수 ID, 비정상 수치, 요약과 프로필이
  불일치하는 결과는 거절합니다. 경사·상승량은 결측 구간을 연결하지 않습니다.

### 문서 저장 모드

| 설정 | 사용 범위 |
| --- | --- |
| `course-analysis.storage=database` (기본값) | 공용 DB 및 신규 적재. 요약 행과 문서를 같은 트랜잭션에 저장·롤백 |
| `course-analysis.storage=file` | 기존 로컬 DB와 해당 DB의 `{analysisId}.json` 파일을 함께 사용할 때 |

환경 변수는 `COURSE_ANALYSIS_STORAGE`입니다. 잘못된 모드명은 시작할 때 거절합니다.
공용 DB를 쓰는 서버와 CLI는 모두 `database` 모드로 맞춥니다. 별도 Storage 버킷,
업로드 키, 프로필 디렉터리 설정은 필요하지 않습니다. DB 문서가 없거나 손상돼도
같은 번호의 로컬 파일로 대체하지 않습니다.

JSONB에는 `formatVersion`, 분석·DEM ID, 문서 SHA-256 및 직렬화 원문 `payload`를
저장합니다. 원문은 JSON 문자열로 보존해 JSONB의 수치 정규화가 `-0.0` 등의 표현과
기존 문서 지문을 바꾸지 않게 합니다. 조회 시 원문의 해시·샘플·요약과 DB 행을
다시 검증하며 입력 파일 경로는 API에 노출하지 않습니다. 기존 문서는 덮어쓰지 않습니다.

V10은 기존 행에 NULL 허용 컬럼을 추가하며, 로컬 파일을 자동 이전하거나 실제
코스를 자동 분석·적재하지 않습니다. 기존 로컬 분석은 **원래 DB + `file` 모드**로
조회합니다. 설정만 `database`로 바꾸면 기존 파일 기반 행은 문서 부재로 503이
됩니다. 공용 DB 전환에는 해당 DB의 현재 코스 경로를 기준으로 분석·검증한 결과가
필요하며 로컬 분석 ID를 그대로 복사하지 않습니다.

`file` 모드의 기본 경로는 `../data/processed/course-analysis-store`입니다.
`COURSE_ANALYSIS_ROOT_PATH` 또는 `course-analysis.root-path`로 일반 경로와
`file:///C:/...` URI를 지정합니다. 이 경로는 `database` 모드에서 사용하지 않습니다.
NTFS/Linux 하드 링크로 완성된 `{analysisId}.json`을 게시하므로 하드 링크를
지원하는 로컬 파일 시스템을 사용합니다. 게시 실패 시 DB 적재도 롤백하고 기존
파일은 덮어쓰지 않습니다. DB 롤백 시 새 파일을 제거합니다. 강제 종료로 남은
고아 파일은 자동으로 덮어쓰지 않으며 DB와 파일을 함께 백업·복구합니다.

### 조회 API

적재 후 일반 서버를 `.\gradlew.bat bootRun`으로 실행합니다.

| 요청 | 응답의 `data` |
| --- | --- |
| `GET /api/v1/courses/{courseId}/analysis` | 분석 ID, 현재/분석 코스 버전, DEM 출처 ID, 요약 `metrics`, `coverage`, `settings`, 품질 사유, `profileUrl` |
| `GET /api/v1/course-analyses/{analysisId}/profile` | 동일 분석의 메타데이터 `analysis`와 `samples` |

임시 사용자 헤더는 필요하지 않습니다. 프로필은 분석 ID로 조회하므로 요약을
가져온 뒤 최신 결과가 바뀌어도 다른 분석의 샘플과 섞이지 않습니다. API는
camelCase이며 각 샘플은 `sampleIndex`, `distanceMeters`,
`coordinate: [경도, 위도]`, `elevationMeters`, `slopePercent`, `sampleStatus`입니다.
경사 단위는 %이고 첫 샘플·결측 구간은 `null`입니다. 거리는 m, 시간은 초이며
아직 계산하지 않은 소요 시간과 v1 문서의 급경사 비율은 `null`입니다.
v2 문서의 `metrics.steepSectionRatioPercent`는 검증된 급경사 거리 비율입니다.
`settings.steepSlopeThresholdPercent`, `steepSlopeMethod`로 기준을 확인하며
이 필드는 v1 응답에서는 생략합니다. 평균 경사 공식은 도입하지 않습니다.

거리·고도·누적 상승/하강량은 DB 요약과 일치 검증을 통과한 저장 문서의 수치를
사용합니다. 단일 요약·비교 요약·프로필 메타데이터가 같은 정밀도로 응답하므로
JDBC 수치 표현의 차이로 동일 분석의 응답이 달라지지 않습니다. 기존 분석을
다시 계산하거나 적재할 필요는 없습니다. 다만 급경사 지표가 없는 기존 결과에
지표를 추가하려면 v2 결과를 새로 생성·적재합니다.

코스는 있지만 분석이 없으면 `200`, `qualityStatus=NO_DATA`,
`qualityReasons=["ANALYSIS_NOT_FOUND"]`와 null 측정값을 반환합니다. 코스 또는
분석 ID가 없으면 `404`, 잘못된 ID는 `400`입니다. 버전·경로·소속 산·기록된
코스 출처가 달라지면 `OUTDATED`와 변경 사유를 반환하고 `recordedQualityStatus`에
원래 품질을 유지합니다. 현재 버전·경로와 맞는 결과를 우선하며 그 안에서는
계산 시각, 분석 ID 순으로 최신 결과를 선택합니다. 저장 문서가 없거나 손상됐거나
DB와 일치하지 않으면 다른 값으로 대체하지 않고 `503 ANALYSIS_503_1`입니다.

```powershell
$analysis = (Invoke-RestMethod "http://localhost:8080/api/v1/courses/1/analysis").data
$analysis
Invoke-RestMethod ("http://localhost:8080" + $analysis.profileUrl)
```

### 테스트

기본 `test`는 문서 검증·저장 모드 선택·DB 저장소 오류·파일 저장·Service·Controller를
검증합니다. PostGIS 통합 테스트는 명시적으로 **별도 로컬 개발 DB**를 지정한
경우에만 실행합니다. 공용 Supabase DB를 테스트 대상으로 설정하지 않습니다.
합성 행·파일은 롤백하며 커밋 후 다른 DataSource로 읽는 테스트는 개별 ID로 정리합니다.
기본 비밀번호는 로컬 `DB_PASSWORD` 설정을 쓰고,
별도 테스트 DB를 쓰면 `ANALYSIS_TEST_DB_USERNAME`, `ANALYSIS_TEST_DB_PASSWORD`를 지정합니다.

```powershell
$env:ANALYSIS_TEST_JDBC_URL = "jdbc:postgresql://127.0.0.1:5433/trail_map"
.\gradlew.bat test --tests "*CourseAnalysis*PostgisIntegrationTest" --rerun-tasks
Remove-Item Env:ANALYSIS_TEST_JDBC_URL
```

실제 Python 산출물의 입력 검증만 추가로 실행하려면 `ANALYSIS_SAMPLE_JSON`을
해당 JSON의 절대 경로로 설정하고 `*CourseAnalysisDocumentReaderTest`를 실행합니다.
DB 모드에서는 별도 DataSource·조회 인스턴스의 문서 조회, JSONB 지문 보존,
적재 멱등성·충돌, 요약·문서·DEM 출처의 원자적 롤백, 품질 상태와 문서 손상을
검증합니다. 기존 파일 모드의 통합 테스트도 함께 유지합니다. 코스 비교 API는
아래 #86을 참고합니다. 실제 13개 코스의 DEM 재분석·적재와 미계산 지표 정책은
#116의 저장 방식 전환과 별도로 검증합니다.

## 동일 산 코스 비교 API (#86)

`GET /api/v1/course-comparisons?courseIds=2,1,3`으로 같은 산의 서로 다른 코스
2~3개를 비교합니다. 임시 사용자 헤더는 필요하지 않습니다. 쉼표로 구분한 ID와
반복 파라미터(`courseIds=2&courseIds=1`)를 모두 지원합니다. 요청한 순서가
응답의 `courses` 순서이며, 중복 ID를 제거하거나 초과한 코스를 잘라서 비교하지 않습니다.

### 응답

기존 공통 성공 응답의 `data`에 다음 값을 반환합니다.

| 필드 | 의미 |
| --- | --- |
| `mountainId`, `mountainName` | 비교하는 현재 소속 산 |
| `courses[].courseId`, `courseName` | 현재 코스 ID와 이름 |
| `courses[].currentCourseVersion` | 현재 DB 코스 버전 |
| `courses[].analysis` | #84와 동일한 분석 요약 전체 |
| `courses[].analysis.analyzedCourseVersion` | 분석이 수행된 코스 버전 |
| `courses[].analysis.metrics` | 거리·최저/최고 고도·누적 상승/하강량 등의 분석값 |
| `courses[].analysis.coverage`, `courses[].analysis.settings` | 분석 범위·설정·단위 확인 상태 |
| `courses[].analysis.qualityStatus`, `courses[].analysis.qualityReasons` | 유효 품질 상태와 사유 |
| `courses[].analysis.profileUrl` | 해당 분석 ID의 고도·경사 프로필 조회 주소 |

분석 ID·DEM 출처 ID·알고리즘 버전·계산 시각·개발용 데이터 구분도 분석 요약에
그대로 포함합니다. 상세 샘플은 `profileUrl`로 #84의 API를 호출합니다.
비교 응답과 프로필 사이에 새 분석이 적재되어도 주소는 원래 분석 ID를 유지합니다.

각 코스의 현재 버전·경로와 맞는 분석을 우선하고, 같은 조건에서는 계산 시각과
분석 ID 순으로 최신 결과를 고릅니다. 분석이 없는 코스도 목록에 남기고
`NO_DATA`, `ANALYSIS_NOT_FOUND`와 null 측정값·프로필 주소를 반환합니다.
`PARTIAL`과 품질 사유를 유지하며, 코스 변경 시 `OUTDATED`와 분석 당시 버전을
반환합니다. 오래된 분석의 수치를 현재 코스의 확정 수치로 표시하지 않습니다.

거리는 m, 고도는 m, 시간은 초, 구간 경사와 급경사 거리 비율은 %입니다. 미계산
소요 시간과 기존 v1의 급경사 결측값을 유지하고 평균 경사 공식은 추가하지 않습니다. 공식 코스 수치가
있어도 서비스 분석의 결측값을 임의로 대체하지 않습니다. `OUTDATED`·`PARTIAL`과
개발용·단위 가정·수직 기준 미확인 상태는 화면에서도 함께 처리해야 합니다.

Service의 읽기 전용 `REPEATABLE_READ` 트랜잭션에서 기본 정보와 최신 분석을
배치 조회하므로 요청 도중 코스가 갱신되어도 DB 버전이 섞이지 않습니다.
각 분석 문서에는 저장 모드에 관계없이 기존의 DB·프로필 일치 검증을 적용합니다.

### 오류

| HTTP | 코드 | 조건 |
| --- | --- | --- |
| 400 | `COMPARISON_400_1` | ID 누락, 2개 미만/3개 초과, 중복, null, 0 또는 음수 |
| 400 | `COMPARISON_400_2` | 코스들이 서로 다른 산에 소속됨 |
| 400 | `GLOBAL_400_3` | 숫자가 아니거나 Long 정수 범위를 넘는 ID |
| 404 | `COMPARISON_404_1` | 선택한 코스 중 존재하지 않는 코스가 있음 |
| 503 | `ANALYSIS_503_1` | 저장된 분석 문서의 부재·손상 또는 DB 요약과 불일치 |

### 로컬 검증

#84의 분석 결과 적재 후 서버를 실행하고 새 PowerShell에서 조회합니다.

```powershell
$comparison = (Invoke-RestMethod "http://localhost:8080/api/v1/course-comparisons?courseIds=1,2,3").data
$comparison.courses | Select-Object courseId, courseName, currentCourseVersion,
    @{Name="qualityStatus"; Expression={$_.analysis.qualityStatus}},
    @{Name="distanceMeters"; Expression={$_.analysis.metrics.distanceMeters}},
    @{Name="profileUrl"; Expression={$_.analysis.profileUrl}}
```

기본 `test`에서 비교 Service·Controller와 분석 배치 조회 테스트를 실행합니다.
명시적으로 개발용 PostGIS를 지정하면 실제 JDBC 배치 조회·최신 버전 선택·품질
상태·경로 변경·파일 오류를 검증하는 통합 테스트도 실행합니다. 합성 테스트용
행과 파일은 모두 롤백하며 기존 개발 코스와 분석 결과는 수정하지 않습니다.

```powershell
$env:ANALYSIS_TEST_JDBC_URL = "jdbc:postgresql://127.0.0.1:5433/trail_map"
.\gradlew.bat test --tests "*CourseComparisonPostgisIntegrationTest" --rerun-tasks
Remove-Item Env:ANALYSIS_TEST_JDBC_URL
```

## 통제정보 조회 (#130)

코스별 담당 사무소 통제정보와 이미지 URL은 [통제정보 조회·적재 계약](docs/park-access-control.md)을 따른다. [수집 방식 및 운영 설정](docs/park-control-import.md)에 따라 V11 적용과 수동 수집을 확인한 후 배포 서버에서 주 1회 자동 실행을 설정한다. 마지막 성공 확인 후 7일이 지나면 오래된 정보로 표시한다.
