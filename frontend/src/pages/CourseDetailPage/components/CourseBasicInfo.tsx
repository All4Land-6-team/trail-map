import type { Course } from "../../../types/course";
import { COURSE_DIFFICULTY_LABELS, formatCourseDuration } from "../../../utils/courseDiscovery";

const DIFFICULTY_STEPS = { beginner: 1, intermediate: 2, advanced: 3 } as const;

/** Visitor guidance remains usable even when DEM analysis has not been generated. */
export function CourseBasicInfo({ course }: { course: Course }) {
  const stops = (course.guide?.routeLabel ?? course.routeLabel).split("~").map(stop => stop.trim()).filter(Boolean);
  const step = course.difficulty ? DIFFICULTY_STEPS[course.difficulty] : 0;
  return <section className="course-basic-info" aria-label="코스 기본 정보">
    {stops.length > 0 && <ol className="course-basic-info__route" aria-label="경유지">
      {stops.map((stop, index) => <li key={`${index}-${stop}`}>{stop}</li>)}
    </ol>}
    <dl className="course-basic-info__stats">
      <div><dt><Icon path="M3 20l6-10 4 6 3-4 5 8z" />난이도</dt>
        <dd>{course.difficulty ? COURSE_DIFFICULTY_LABELS[course.difficulty] : "정보 없음"}
          {step > 0 && <span className="course-basic-info__level" aria-hidden="true">
            {[1, 2, 3].map(level => <i key={level} className={level <= step ? "is-on" : undefined} />)}</span>}
          {course.guide && <small>공식 등급 {course.guide.difficultyGrade}</small>}</dd></div>
      <div><dt><Icon path="M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2" />소요 시간</dt>
        <dd>{formatCourseDuration(course.durationMinutes)}{course.durationMinutes !== null && <small>공식 안내</small>}</dd></div>
      <div><dt><Icon path="M4 18c4 0 4-12 8-12s4 12 8 12" />경로 길이</dt>
        <dd>{course.distanceKm.toFixed(2)} km<small>지도 경로 기준</small></dd></div>
    </dl>
  </section>;
}

function Icon({ path }: { path: string }) {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>;
}
