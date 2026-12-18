package com.all4land.trailmap.domain.user.service;

import com.all4land.trailmap.domain.user.error.UserErrorCode;
import com.all4land.trailmap.domain.user.exception.UserException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * 회원 탈퇴.
 * - 내가 만든 데이터(일정 · 기록 · 스팟 · 후기 · 사진 · 담은 코스)는 삭제 표시(deleted_at)로 화면에서 뺀다.
 * - 내가 누른 스팟 투표와 로그인 세션은 지운다.
 * - 계정 행은 다른 테이블이 참조하고 있어 지우지 않고, 이메일 · 비밀번호 · 닉네임을 비워 다시 로그인할 수 없게 한다.
 *   같은 이메일로 다시 가입할 수 있다.
 * - 다른 사람이 쓴 후기 · 투표는 내 스팟에 달린 것이라도 그대로 둔다.
 * - R2의 사진 파일은 지우지 않는다(삭제 표시한 사진 행과 함께 복구할 수 있게 둔다).
 */
@Service
@RequiredArgsConstructor
public class UserWithdrawalService {

    /** 삭제 표시할 테이블. 참조하는 쪽부터 적는다. */
    private static final List<String> SOFT_DELETE_TABLES = List.of(
            "photo",
            "spot_review",
            "course_review",
            "mountain_review",
            "user_spot",
            "saved_course",
            "hike_record",
            "hike_schedule"
    );

    private final JdbcTemplate jdbcTemplate;

    @Transactional
    public void withdraw(Long userId) {
        List<Long> found = jdbcTemplate.queryForList(
                "SELECT user_id FROM app_user WHERE user_id = ? FOR UPDATE", Long.class, userId);
        if (found.isEmpty()) throw new UserException(UserErrorCode.USER_NOT_FOUND);

        for (String table : SOFT_DELETE_TABLES) {
            jdbcTemplate.update("UPDATE " + table + " SET deleted_at = now(), updated_at = now()"
                    + " WHERE user_id = ? AND deleted_at IS NULL", userId);
        }
        jdbcTemplate.update("DELETE FROM spot_vote WHERE user_id = ?", userId);
        jdbcTemplate.update("DELETE FROM user_session WHERE user_id = ?", userId);
        jdbcTemplate.update("UPDATE app_user SET email = NULL, password_hash = NULL, nickname = NULL, updated_at = now()"
                + " WHERE user_id = ?", userId);
    }
}
