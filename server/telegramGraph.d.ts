/** Render the strongest directed folder connections, with labels keyed to the caption. */
export declare function telegramGraph(folderEdges: readonly {
    from: string;
    to: string;
    count: number;
}[]): {
    png: Buffer<ArrayBuffer>;
    caption: string;
};
