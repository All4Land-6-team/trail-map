UPDATE review_environment
SET weather_status = 'FAILED'
WHERE weather_status = 'SUCCESS'
  AND weather_code IS NULL;
