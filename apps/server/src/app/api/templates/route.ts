import { templates, type Template } from '@helix-study/shared';
import { route } from '../../../lib/http';

/** The system templates, in both languages, for clients that don't bundle them (desktop). */
export const GET = route(async (): Promise<Template[]> => templates);
