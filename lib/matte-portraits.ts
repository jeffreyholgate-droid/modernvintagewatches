export type PortraitStatus = 'ready' | 'selected' | 'needs-source' | 'source-changed';

export interface CoverProof {
  itemId: string;
  title: string;
  sourceUrl: string | null;
  creamUrl: string | null;
  proofUrl: string | null;
  previousUrl?: string;
  square?: true;
  qualityHold?: true;
  qualityNote: string | null;
  status: 'ready' | 'held' | 'source-changed' | 'rejected';
}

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
