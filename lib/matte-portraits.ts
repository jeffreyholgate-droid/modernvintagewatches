export type PortraitStatus = 'ready' | 'selected' | 'needs-source' | 'source-changed';

export interface MattePortrait {
  itemId: string;
  title: string;
  published: boolean;
  sourceUrl: string | null;
  sourcePhotoIndex: number | null;
  outputSha256: string | null;
  qualityNote: string;
  status: PortraitStatus;
}
