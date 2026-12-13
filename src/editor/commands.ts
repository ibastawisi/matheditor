import { Alert, Announcement } from '@/types';
import { LexicalCommand, createCommand } from 'lexical';

export const ANNOUNCE_COMMAND: LexicalCommand<Readonly<Announcement>> = createCommand();
export const ALERT_COMMAND: LexicalCommand<Readonly<Alert>> = createCommand();

/** Update tag for non-content changes (e.g. signed URLs, revision switches) that should not trigger document saves */
export const SKIP_SAVE_TAG = "skip-save";
