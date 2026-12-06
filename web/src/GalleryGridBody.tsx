import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Empty, Spin } from 'antd';
import ImageCard from './ImageCard';
import { useGalleryContext } from './GalleryContext';
import type { FileDetails } from './types';
import { perfMeasure } from './perf';

const ENDLESS_STEP = 40;

interface GalleryGridBodyProps {
    imagesDetailsList: FileDetails[];
    currentFolder: string;
    onInfoClick: (image: FileDetails) => void;
    onVideoClick: (imageName: string | undefined) => void;
}

interface DateSection {
    key: string;
    date: string | null;
    items: FileDetails[];
}

/**
 * CSS-grid gallery body. Unlike a JS virtualizer, changing the card width or
 * the container width is handled natively by the browser; React does not need
 * to recompute row positions. In endless mode only a growing prefix is mounted,
 * and ImageCard loads thumbnails only within the viewport plus two rows.
 */
const GalleryGridBody = ({ imagesDetailsList, currentFolder, onInfoClick, onVideoClick }: GalleryGridBodyProps) => {
    const {
        dataRevision,
        loading,
        sortMethod,
        settings,
        pageMode,
        pageIndex,
        selectedSet,
        selectImage,
        deleteAssets,
        setPreviewingVideo,
        setPreviewMode,
        setOpen,
        isAssetTrashed,
        isAssetFavorite,
        toggleAssetTag,
        setHoveredAssetUrl,
        setPreviewAssetUrl,
    } = useGalleryContext();
    const scrollRef = useRef<HTMLDivElement>(null);
    const sentinelRef = useRef<HTMLDivElement>(null);
    const endlessLoadingRef = useRef(false);
    const [endlessPages, setEndlessPages] = useState(1);

    const pageSize = pageMode === 'endless' ? null : pageMode;
    const pageCount = pageSize ? Math.max(1, Math.ceil(imagesDetailsList.length / pageSize)) : 1;
    const safePageIndex = Math.min(pageIndex, pageCount - 1);
    const endlessPagesCount = Math.max(1, Math.ceil(imagesDetailsList.length / ENDLESS_STEP));
    const hasMoreEndless = pageMode === 'endless' && endlessPages < endlessPagesCount;
    const visibleItems = useMemo(() => {
        if (pageSize) {
            return imagesDetailsList.slice(safePageIndex * pageSize, (safePageIndex + 1) * pageSize);
        }
        return imagesDetailsList.slice(0, Math.min(endlessPages * ENDLESS_STEP, imagesDetailsList.length));
    }, [imagesDetailsList, pageSize, safePageIndex, endlessPages]);

    const sections = useMemo<DateSection[]>(() => {
        if (!settings.showDateDivider || (sortMethod !== 'Date ↓' && sortMethod !== 'Date ↑')) {
            return [{ key: 'all', date: null, items: visibleItems }];
        }
        const grouped: { [date: string]: FileDetails[] } = {};
        visibleItems.forEach((item) => {
            const date = item.timestamp ? new Date(item.timestamp * 1000).toISOString().slice(0, 10) : 'Unknown';
            if (!grouped[date]) grouped[date] = [];
            grouped[date].push(item);
        });
        return Object.entries(grouped).map(([date, items]) => ({ key: date, date, items }));
    }, [visibleItems, settings.showDateDivider, sortMethod]);

    useEffect(() => {
        endlessLoadingRef.current = false;
        setEndlessPages(1);
        scrollRef.current?.scrollTo({ top: 0 });
    }, [currentFolder, pageMode, pageIndex]);

    const loadNextEndlessPage = useCallback(() => {
        if (endlessLoadingRef.current || !hasMoreEndless) return;
        endlessLoadingRef.current = true;
        setEndlessPages((pages) => Math.min(endlessPagesCount, pages + 1));
        window.requestAnimationFrame(() => {
            endlessLoadingRef.current = false;
        });
    }, [endlessPagesCount, hasMoreEndless]);

    // The bottom sentinel loads the next page slightly before it scrolls into
    // view. The new observer after each page also catches the case where the
    // viewport is tall enough to show the next sentinel immediately.
    useEffect(() => {
        if (pageMode !== 'endless' || !hasMoreEndless) return;
        const root = scrollRef.current;
        const sentinel = sentinelRef.current;
        if (!root || !sentinel) return;
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) loadNextEndlessPage();
        }, { root, rootMargin: '800px 0px' });
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [endlessPages, hasMoreEndless, loadNextEndlessPage, pageMode]);

    useEffect(() => {
        setEndlessPages((pages) => Math.min(pages, endlessPagesCount));
    }, [endlessPagesCount]);

    useEffect(() => {
        if (loading || dataRevision === 0) return;
        const frame = window.requestAnimationFrame(() => {
            perfMeasure('grid.firstPaint', 'data.ready', { items: visibleItems.length, folder: currentFolder });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [loading, dataRevision]);

    const thumbSize = Math.min(600, Math.max(160, settings.thumbSize ?? 350));
    const cardHeight = Math.round(thumbSize * (450 / 350));

    return (
        <div
            className="gallery-grid-body"
            style={{
                width: '100%',
                height: '100%',
                position: 'relative',
                ['--gallery-card-width' as string]: `${thumbSize}px`,
                ['--gallery-card-height' as string]: `${cardHeight}px`,
            } as React.CSSProperties}
        >
            <div className="gallery-scroll" ref={scrollRef}>
                {imagesDetailsList.length === 0 ? (
                    <Empty
                        style={{
                            position: 'absolute',
                            top: '50%',
                            left: '50%',
                            transform: 'translate(-50%, -50%)',
                        }}
                        description={'No images found'}
                    />
                ) : (
                    <>
                        {sections.map((section) => (
                            <section className="gallery-date-section" key={section.key}>
                                {section.date && (
                                    <div className="gallery-date-header">
                                        <span className="gallery-date-divider-text">{section.date}</span>
                                    </div>
                                )}
                                <div className="gallery-cards-grid">
                                    {section.items.map((image) => (
                                        <ImageCard
                                            image={image}
                                            key={image.url}
                                            dragFolder={image.folderKey ?? currentFolder}
                                            onInfoClick={onInfoClick}
                                            onVideoClick={onVideoClick}
                                            settings={settings}
                                            selectedSet={selectedSet}
                                            selectImage={selectImage}
                                            deleteAssets={deleteAssets}
                                            setPreviewingVideo={setPreviewingVideo}
                                            setPreviewMode={setPreviewMode}
                                            setOpen={setOpen}
                                            trash={isAssetTrashed(image.url)}
                                            favorite={isAssetFavorite(image.url)}
                                            onToggleFavorite={() => toggleAssetTag(image.url, 'favorite')}
                                            onToggleTrash={() => toggleAssetTag(image.url, 'trash')}
                                            setHoveredAssetUrl={setHoveredAssetUrl}
                                            setPreviewAssetUrl={setPreviewAssetUrl}
                                        />
                                    ))}
                                </div>
                            </section>
                        ))}
                        {hasMoreEndless && (
                            <div className="gallery-endless-more" ref={sentinelRef}>
                                <Spin size="small" />
                            </div>
                        )}
                    </>
                )}
            </div>
        </div>
    );
};

export default GalleryGridBody;
