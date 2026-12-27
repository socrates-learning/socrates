import * as learnerCardSearch from '../../lib/learner-card-search.ts';
import { deriveCreatorCapabilities } from '../../lib/creator-capabilities.ts';

// Rendering boundaries only. These scenarios must never call a live server action.
export const workspaceDependencies = {
  '@/components/TopicDetachmentDialog': { TopicDetachmentDialog() {} },
  '@/components/TopicAssignmentWorkspace': { TopicAssignmentWorkspace: ({ children }) => children },
  '@/components/TopicLocationDialog': { TopicLocationDialog() {} },
  '@/lib/learner-card-search': learnerCardSearch,
  '@/lib/creator-concept-navigation': {
    authorizeConceptNavigation() { throw new Error('Unexpected Concept navigation'); },
  },
};

export function adminCapabilities() {
  return deriveCreatorCapabilities({
    role: 'admin', userId: 'owner',
    library: { activeLibraryId: 'library', canAccessActiveLibrary: true, canManageActiveLibrary: true },
  });
}
