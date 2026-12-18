import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Tooltip } from 'antd';
import PlayCircleFilled from '@ant-design/icons/lib/icons/PlayCircleFilled';
import PauseCircleFilled from '@ant-design/icons/lib/icons/PauseCircleFilled';
import SoundOutlined from '@ant-design/icons/lib/icons/SoundOutlined';
import AudioMutedOutlined from '@ant-design/icons/lib/icons/AudioMutedOutlined';
import FullscreenOutlined from '@ant-design/icons/lib/icons/FullscreenOutlined';
import FullscreenExitOutlined from '@ant-design/icons/lib/icons/FullscreenExitOutlined';

interface GalleryVideoPlayerProps {
    src: string;
    poster?: string;
}

function formatTime(seconds: number): string {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const total = Math.floor(seconds);
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const base = `${minutes}:${String(secs).padStart(2, '0')}`;
    return hours > 0 ? `${hours}:${base.replace(/^(\d):/, '0$1:')}` : base;
}

/**
 * Gallery-styled video element for the full preview. Controls are rendered
 * separately so they match the rest of the dark/light gallery UI instead of
 * the browser's native control bar.
 */
const GalleryVideoPlayer = ({ src, poster }: GalleryVideoPlayerProps) => {
    const wrapperRef = useRef<HTMLDivElement>(null);
    const videoRef = useRef<HTMLVideoElement>(null);
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(true);
    const [volume, setVolume] = useState(1);
    const [duration, setDuration] = useState(0);
    const [current, setCurrent] = useState(0);
    const [fullscreen, setFullscreen] = useState(false);

    useEffect(() => {
        const video = videoRef.current;
        if (!video) return;
        video.muted = true;
        video.volume = 1;
        setMuted(true);
        setVolume(1);
        setPlaying(false);
        setCurrent(0);
        video.play().catch(() => { });
    }, [src]);

    useEffect(() => {
        const onChange = () => setFullscreen(document.fullscreenElement === wrapperRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    const togglePlay = useCallback(() => {
        const video = videoRef.current;
        if (!video) return;
        if (video.paused) {
            video.play().catch(() => { });
        } else {
            video.pause();
        }
    }, []);

    const toggleMuted = useCallback(() => {
        const video = videoRef.current;
        if (!video) return;
        const next = !video.muted;
        video.muted = next;
        setMuted(next);
        if (!next && video.volume === 0) {
            video.volume = 1;
            setVolume(1);
        }
    }, []);

    const changeVolume = (value: number) => {
        const video = videoRef.current;
        if (!video) return;
        video.volume = value;
        video.muted = value === 0;
        setVolume(value);
        setMuted(value === 0);
    };

    const toggleFullscreen = () => {
        const wrapper = wrapperRef.current;
        if (!wrapper) return;
        if (document.fullscreenElement === wrapper) {
            document.exitFullscreen?.().catch(() => { });
        } else {
            wrapper.requestFullscreen?.().catch(() => { });
        }
    };

    const progress = duration > 0 ? Math.max(0, Math.min(100, (current / duration) * 100)) : 0;

    return (
        <div
            ref={wrapperRef}
            className="gallery-video-player"
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
        >
            <video
                ref={videoRef}
                src={src}
                poster={poster}
                autoPlay
                muted={muted}
                loop
                playsInline
                preload="auto"
                onClick={togglePlay}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onLoadedMetadata={(event) => setDuration(event.currentTarget.duration || 0)}
                onTimeUpdate={(event) => setCurrent(event.currentTarget.currentTime || 0)}
            />
            <div
                className="gallery-video-controls"
                onClick={(event) => event.stopPropagation()}
                onMouseDown={(event) => event.stopPropagation()}
            >
                <Tooltip title={playing ? 'Pause' : 'Play'}>
                    <Button
                        size="small"
                        type="text"
                        icon={playing ? <PauseCircleFilled /> : <PlayCircleFilled />}
                        onClick={togglePlay}
                        aria-label={playing ? 'Pause video' : 'Play video'}
                    />
                </Tooltip>
                <span className="gallery-video-time">
                    {formatTime(current)} / {formatTime(duration)}
                </span>
                <input
                    className="gallery-video-progress"
                    type="range"
                    min={0}
                    max={duration || 0}
                    step={0.01}
                    value={Math.min(current, duration || 0)}
                    onChange={(event) => {
                        const video = videoRef.current;
                        if (!video) return;
                        const next = Number(event.target.value);
                        video.currentTime = next;
                        setCurrent(next);
                    }}
                    style={{ ['--gallery-progress' as string]: `${progress}%` }}
                    aria-label="Video position"
                />
                <Tooltip title={muted ? 'Unmute' : 'Mute'}>
                    <Button
                        size="small"
                        type="text"
                        icon={muted ? <AudioMutedOutlined /> : <SoundOutlined />}
                        onClick={toggleMuted}
                        aria-label={muted ? 'Unmute video' : 'Mute video'}
                    />
                </Tooltip>
                <input
                    className="gallery-video-volume"
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={muted ? 0 : volume}
                    onChange={(event) => changeVolume(Number(event.target.value))}
                    aria-label="Video volume"
                />
                <Tooltip title={fullscreen ? 'Exit fullscreen' : 'Fullscreen'}>
                    <Button
                        size="small"
                        type="text"
                        icon={fullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
                        onClick={toggleFullscreen}
                        aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                    />
                </Tooltip>
            </div>
        </div>
    );
};

export default GalleryVideoPlayer;
