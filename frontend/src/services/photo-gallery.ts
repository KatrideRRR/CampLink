export type GalleryDirection = 'previous' | 'next';

export function resolveGallerySwipe(
    startX: number,
    startY: number,
    endX: number,
    endY: number
): GalleryDirection | null {
    const dx = endX - startX;
    const dy = endY - startY;

    if (
        Math.abs(dx) < 55 ||
        Math.abs(dx) < Math.abs(dy) * 1.25
    ) {
        return null;
    }

    return dx < 0 ? 'next' : 'previous';
}

export function neighboringPhotos(
    ids: string[],
    currentId: string
): string[] {
    const index = ids.indexOf(currentId);

    if (index < 0) return [currentId];

    return [
        ids[index],
        ids[index - 1],
        ids[index + 1],
    ].filter((id): id is string => Boolean(id));
}
