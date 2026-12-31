import { Capacitor, registerPlugin } from '@capacitor/core';
import { supabase } from './supabase';

interface AeraApplePlugin {
  signIn(): Promise<{ identityToken: string; nonce: string; fullName?: string }>;
  trialEligibility(options: { productId: string }): Promise<{ eligible: boolean }>;
}

const Apple = registerPlugin<AeraApplePlugin>('AeraApple');
export const isNativeAppleLogin = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios';

export async function signInWithApple() {
  const credential = await Apple.signIn();
  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
    nonce: credential.nonce,
  });
  if (error) throw error;
  if (!data.session || !data.user) throw new Error('Apple sign-in did not create a session. Please try again.');
  // Apple only sends the name during the first authorization. Preserve existing metadata.
  if (credential.fullName && !data.user.user_metadata?.full_name) {
    await supabase.auth.updateUser({ data: { full_name: credential.fullName } }).catch(() => undefined);
  }
  return data.session;
}

export async function isEligibleForAppleTrial(productId: string): Promise<boolean> {
  try {
    return (await Apple.trialEligibility({ productId })).eligible === true;
  } catch {
    // Never promise a free trial if eligibility cannot be confirmed.
    return false;
  }
}
