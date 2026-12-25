export interface NoteSummary {
	id: string;
	title: string;
}

export interface NoteReader {
	list(): Promise<NoteSummary[]>;
	read(id: string): Promise<string | null>;
}
