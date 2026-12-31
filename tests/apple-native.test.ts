import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  trialEligibility: vi.fn(),
  signInWithIdToken: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'ios' },
  registerPlugin: () => ({ signIn: mocks.signIn, trialEligibility: mocks.trialEligibility }),
}));
vi.mock('../services/supabase', () => ({
  supabase: { auth: { signInWithIdToken: mocks.signInWithIdToken, updateUser: mocks.updateUser } },
}));
import { signInWithApple, isEligibleForAppleTrial } from '../services/appleNative';

describe('native Apple authentication', () => {
  beforeEach(() => vi.resetAllMocks());
  it('exchanges the Apple token and un-hashed nonce for a real Supabase session', async () => {
    mocks.signIn.mockResolvedValue({ identityToken: 'test-token', nonce: 'original-nonce', fullName: 'Test Name' });
    const user = { id: 'user-id', user_metadata: {} };
    const session = { user };
    mocks.signInWithIdToken.mockResolvedValue({ data: { session, user }, error: null });
    mocks.updateUser.mockResolvedValue({ error: null });
    expect(await signInWithApple()).toBe(session);
    expect(mocks.signInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'test-token', nonce: 'original-nonce' });
    expect(mocks.updateUser).toHaveBeenCalledWith({ data: { full_name: 'Test Name' } });
  });
  it('does not create a session locally on cancellation or invalid token', async () => {
    mocks.signIn.mockRejectedValue({ code: 'APPLE_CANCELLED' });
    await expect(signInWithApple()).rejects.toMatchObject({ code: 'APPLE_CANCELLED' });
    expect(mocks.signInWithIdToken).not.toHaveBeenCalled();
    mocks.signIn.mockResolvedValue({ identityToken: 'invalid', nonce: 'nonce' });
    mocks.signInWithIdToken.mockResolvedValue({ data: {}, error: new Error('Invalid token') });
    await expect(signInWithApple()).rejects.toThrow('Invalid token');
  });
  it('only presents a free trial when StoreKit verifies eligibility', async () => {
    mocks.trialEligibility.mockResolvedValueOnce({ eligible: true }).mockResolvedValueOnce({ eligible: false }).mockRejectedValueOnce(new Error('Unavailable'));
    expect(await isEligibleForAppleTrial('monthly')).toBe(true);
    expect(await isEligibleForAppleTrial('monthly')).toBe(false);
    expect(await isEligibleForAppleTrial('monthly')).toBe(false);
  });
});
