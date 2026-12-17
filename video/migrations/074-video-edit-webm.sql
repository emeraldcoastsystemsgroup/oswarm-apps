-- CHANGE LOG
-- 1 | maintainer@emeraldcoastsystemsgroup.com | Retain original VP8 and VP9 WebM clips with optional Opus in the existing private media table.
ALTER TABLE video_edit_assets
  DROP CONSTRAINT IF EXISTS video_edit_assets_container_check,
  DROP CONSTRAINT IF EXISTS video_edit_assets_video_codec_check,
  DROP CONSTRAINT IF EXISTS video_edit_assets_audio_codec_check,
  DROP CONSTRAINT IF EXISTS video_edit_assets_check,
  DROP CONSTRAINT IF EXISTS video_edit_assets_media_profile_check;

ALTER TABLE video_edit_assets ADD CONSTRAINT video_edit_assets_media_profile_check CHECK (
  CASE WHEN kind = 'video' THEN
    width IS NOT NULL AND height IS NOT NULL AND width::bigint * height <= 2073600
    AND frames <= 900 AND has_audio = (audio_codec IS NOT NULL) AND video_codec IS NOT NULL
    AND ((container = 'mp4' AND video_codec = 'h264' AND (audio_codec IS NULL OR audio_codec = 'aac'))
      OR (container = 'webm' AND video_codec IN ('vp8', 'vp9') AND (audio_codec IS NULL OR audio_codec = 'opus')))
  ELSE
    kind = 'audio' AND container = 'wav' AND video_codec IS NULL AND width IS NULL AND height IS NULL
    AND has_audio AND audio_codec IS NOT NULL
    AND audio_codec IN ('pcm_s16le', 'pcm_s24le', 'pcm_s32le', 'pcm_f32le') AND byte_length <= 33554432
  END
);
