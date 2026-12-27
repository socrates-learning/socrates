import { isAppearance, isTheme, type Preference } from '@/lib/appearance';
import { normalizeDisplayName, normalizePersonalDetails, type PersonalDetails } from '@/lib/personal-profile';
import { ProfileError, profileAccount, profileBody, profilePrivateHeaders, profileResponse, requireProfileOrigin } from '@/lib/personal-profile-server';

export async function PUT(request: Request) {
  return profileResponse(async () => {
    requireProfileOrigin(request);
    const { client, user } = await profileAccount();
    const expectedOwner = request.headers.get('x-profile-owner');
    if (expectedOwner !== null && expectedOwner !== user.id) {
      throw new ProfileError(409, 'Your account changed. Reload your profile before saving.');
    }
    let preference: Preference | undefined;
    let displayName: string | undefined;
    let details: PersonalDetails | undefined;
    try {
      const input = JSON.parse((await profileBody(request, 4096)).toString('utf8'));
      const allowed = ['displayName', 'details', 'theme', 'appearance'];
      if (!input || typeof input !== 'object' || Array.isArray(input) ||
          Object.keys(input).some(key => !allowed.includes(key)) ||
          (!Object.hasOwn(input, 'displayName') && (!Object.hasOwn(input, 'theme') || Object.hasOwn(input, 'details')))) {
        throw new Error('Invalid profile fields.');
      }
      if (Object.hasOwn(input, 'appearance') || Object.hasOwn(input, 'theme')) {
        if (!isAppearance(input.appearance) || !isTheme(input.theme)) throw new Error('Choose a valid theme and mode.');
        preference = { appearance: input.appearance, theme: input.theme };
      }
      if (Object.hasOwn(input, 'displayName')) displayName = normalizeDisplayName(input.displayName);
      if (Object.hasOwn(input, 'details')) details = normalizePersonalDetails(input.details);
    } catch (error) {
      if (error instanceof ProfileError) throw error;
      throw new ProfileError(400, error instanceof SyntaxError ? 'Invalid profile input.' : error instanceof Error ? error.message : 'Invalid profile input.');
    }
    // Reuse the existing Home name field. No email, identity or role updates.
    const result = await client.auth.updateUser({ data: {
      ...(displayName !== undefined ? { full_name: displayName } : {}),
      ...(details ? { socrates_profile: details } : {}),
      ...(preference ? { socrates_theme: preference.theme, socrates_appearance: preference.appearance } : {}),
    } });
    if (result.error) throw new ProfileError(503, preference ? 'Profile changes could not be saved. Please try again.' : 'Your display name could not be saved. Please try again.');
    // Home reads verified JWT metadata. Refresh it so the greeting changes now.
    const refreshed = await client.auth.refreshSession().catch(() => ({ error: true }));
    return Response.json({ displayName, ...preference, ...(details ? { details } : {}), refreshRequired: Boolean(refreshed.error) }, { headers: profilePrivateHeaders });
  });
}
