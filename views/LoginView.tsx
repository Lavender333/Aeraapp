
import React, { useEffect, useState } from 'react';
import { UserProfile, ViewState } from '../types';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { StorageService } from '../services/storage';
import {
  clearPendingCommunityInvite,
  DEMO_COMMUNITY_QR_SEEDS,
  getPendingCommunityInvite,
  resolveCommunityInvite,
} from '../services/communityInvite';
import { supabase } from '../services/supabase';
import { shouldCompleteNewAccountSetup } from '../services/accountSetup';
import { getPendingOrganizationCode, hasPendingOrganizationCode } from '../services/organizationCodeIntent';
import { t } from '../services/translations';
import { Capacitor } from '@capacitor/core';
import { isNativeAppleLogin, signInWithApple } from '../services/appleNative';
import { LogIn, AlertOctagon, Mail, KeyRound, HelpCircle, FileDown } from 'lucide-react';

const IS_PRODUCTION = import.meta.env.PROD;

// Phone Formatter Utility
const formatPhoneNumber = (value: string) => {
  if (!value) return value;
  const phoneNumber = value.replace(/[^\d]/g, '');
  const phoneNumberLength = phoneNumber.length;
  if (phoneNumberLength < 4) return phoneNumber;
  if (phoneNumberLength < 7) {
    return `(${phoneNumber.slice(0, 3)}) ${phoneNumber.slice(3)}`;
  }
  return `(${phoneNumber.slice(0, 3)}) ${phoneNumber.slice(3, 6)}-${phoneNumber.slice(6, 10)}`;
};

export const LoginView: React.FC<{ setView: (v: ViewState) => void }> = ({ setView }) => {
    // Defensive: fallback for missing or malformed profile
    const safeGetProfile = (): Partial<UserProfile> => {
      try {
        const profile = StorageService.getProfile();
        if (!profile || typeof profile !== 'object') return {};
        return profile;
      } catch (e) {
        return {};
      }
    };
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [showReset, setShowReset] = useState(false);
  const [isRecovery, setIsRecovery] = useState(false);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isDownloadingAbout, setIsDownloadingAbout] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [isAppleSigningIn, setIsAppleSigningIn] = useState(false);
  const [pendingCommunityId, setPendingCommunityId] = useState('');
  const pendingOrganizationCode = getPendingOrganizationCode();
  const organizationCodeIntent = hasPendingOrganizationCode();
  const pendingCommunityName = pendingCommunityId
    ? StorageService.getOrganization(pendingCommunityId)?.name || DEMO_COMMUNITY_QR_SEEDS.find((seed) => seed.communityId === pendingCommunityId)?.name || pendingCommunityId
    : '';

  const resolvePostLoginView = (
    role: string,
    onboardComplete: boolean,
    accountEmail: string,
  ): ViewState => {
    const requestedView = sessionStorage.getItem('postLoginView');
    if (organizationCodeIntent) {
      return 'SETTINGS';
    }
    if (requestedView === 'BUYER_PORTAL' && ['ADMIN', 'BUYER'].includes(role) && onboardComplete) {
      sessionStorage.removeItem('postLoginView');
      return 'BUYER_PORTAL';
    }
    if (requestedView === 'LEAD_INTAKE' && ['ADMIN', 'ORG_ADMIN'].includes(role) && onboardComplete) {
      sessionStorage.removeItem('postLoginView');
      return 'LEAD_INTAKE';
    }
    if (requestedView === 'LEAD_ADMIN' && role === 'ADMIN' && onboardComplete) {
      sessionStorage.removeItem('postLoginView');
      return 'LEAD_ADMIN';
    }
    sessionStorage.removeItem('postLoginView');
    if (shouldCompleteNewAccountSetup(accountEmail, onboardComplete)) return 'ACCOUNT_SETUP';
    if (role === 'BUYER') return 'BUYER_PORTAL';
    if (role === 'INSTITUTION_ADMIN' || role === 'ORG_ADMIN') return 'ORG_DASHBOARD';
    return 'DASHBOARD';
  };

  useEffect(() => {
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const isRecoveryFlow = hash.includes('type=recovery') || search.includes('type=recovery');
    if (isRecoveryFlow) {
      setIsRecovery(true);
      setShowReset(true);
      setInfo('Enter a new password to finish resetting your account.');
    }
    const pendingInvite = getPendingCommunityInvite();
    if (pendingInvite?.communityId) {
      setPendingCommunityId(pendingInvite.communityId);
    }
  }, []);

  const handleLogin = async () => {
    setError('');
    setInfo('');
    try {
      setIsLoggingIn(true);
      const normalizedEmail = String(email || '').trim().toLowerCase();
      const enteredPassword = String(password || '');
      if (!normalizedEmail || !enteredPassword) {
        setError('Email and password are required.');
        return;
      }
      console.log('Attempting login with email:', normalizedEmail);
      await StorageService.loginWithCredentials(normalizedEmail, enteredPassword);
      const profile: Partial<UserProfile> = safeGetProfile();
      const pendingInvite = getPendingCommunityInvite();
      // Defensive: fallback values for missing fields
      const id = profile.id || '';
      const name = profile.fullName || '';
      const role = profile.role || 'GENERAL_USER';
      const onboardComplete = Boolean(profile.onboardComplete || StorageService.isProfileComplete(profile));
      console.log('Login successful! Profile:', { 
        id, 
        name, 
        role, 
        onboardComplete 
      });
      const inviteResolution = resolveCommunityInvite(profile.communityId, pendingInvite);
      if (inviteResolution === 'already-connected') clearPendingCommunityInvite();
      const nextView = inviteResolution === 'needs-confirmation' && onboardComplete
        ? 'SETTINGS'
        : resolvePostLoginView(
            String(role || '').toUpperCase(),
            Boolean(onboardComplete),
            profile.email || normalizedEmail,
          );
      console.log('Redirecting to', nextView);
      if (nextView === 'DASHBOARD') {
        sessionStorage.setItem('showCommunityConnectPromptOnLogin', '1');
      }
      setView(nextView);
    } catch (e: any) {
      console.error('Login error:', e);
      const message = String(e?.message || 'Login failed.');
      if (message.toLowerCase().includes('email not confirmed')) {
        setError('Please verify your email first, then log in to continue setup.');
      } else {
        setError(message);
      }
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleAppleLogin = async () => {
    if (isAppleSigningIn || isLoggingIn) return;
    setError('');
    setInfo('');
    setIsAppleSigningIn(true);
    try {
      const session = await signInWithApple();
      // Keep the existing authenticated bootstrap and onboarding flow, including
      // pending community invitations. Supabase persists this session across reloads.
      const cached = safeGetProfile();
      if (cached.id && cached.id !== 'guest' && cached.id !== session.user.id) {
        StorageService.logoutUser();
      }
      window.location.reload();
    } catch (error: any) {
      if (error?.code !== 'APPLE_CANCELLED') {
        setError('Apple sign-in could not be completed. ' + (error?.message || 'Please try again or use email login.'));
      }
    } finally {
      setIsAppleSigningIn(false);
    }
  };

  const handleDemoLogin = (demoPhone: string) => {
    if (IS_PRODUCTION) {
      setError('Demo login is disabled in production.');
      return;
    }
    // We set the state and immediately trigger login logic to avoid double-click requirement
    setPhone(demoPhone);
    console.log('Demo login with phone:', demoPhone);
    const result = (StorageService as unknown as { loginUser: (phone: string) => { success?: boolean; message?: string } }).loginUser(demoPhone);
    
    if (!result.success) {
      console.error('Demo login failed:', result.message);
      setError(result.message || 'Demo Login Failed');
      return;
    }
    
    // Defensive: fallback for missing or malformed profile
    const profile: Partial<UserProfile> = safeGetProfile();
    const pendingInvite = getPendingCommunityInvite();
    const id = profile.id || '';
    const name = profile.fullName || '';
    const role = profile.role || 'GENERAL_USER';
    const onboardComplete = Boolean(profile.onboardComplete || StorageService.isProfileComplete(profile));
    console.log('Demo login successful! Profile:', { 
      id, 
      name, 
      role, 
      onboardComplete 
    });
    const inviteResolution = resolveCommunityInvite(profile.communityId, pendingInvite);
    if (inviteResolution === 'already-connected') clearPendingCommunityInvite();
    const nextView = inviteResolution === 'needs-confirmation' && onboardComplete
      ? 'SETTINGS'
      : resolvePostLoginView(
          String(role || '').toUpperCase(),
          Boolean(onboardComplete),
          profile.email || '',
        );
    console.log('Redirecting to', nextView);
    if (nextView === 'DASHBOARD') {
      sessionStorage.setItem('showCommunityConnectPromptOnLogin', '1');
    }
    setView(nextView);
  };

  const handleAboutAeraDownload = async () => {
    setError('');
    setInfo('');
    try {
      setIsDownloadingAbout(true);
      const { jsPDF } = await import('jspdf');
      const doc = new jsPDF({ unit: 'pt', format: 'letter' });
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 54;
      const contentWidth = pageWidth - margin * 2;

      const drawParagraph = (text: string, y: number, fontSize = 11, lineHeight = 16) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(fontSize);
        const lines = doc.splitTextToSize(text, contentWidth);
        doc.text(lines, margin, y);
        return y + lines.length * lineHeight;
      };

      let y = 64;
      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, pageWidth, 120, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(24);
      doc.text('About AERA', margin, y);
      y += 28;
      doc.setFontSize(12);
      doc.setFont('helvetica', 'normal');
      doc.text('Accelerated Emergency Response Application', margin, y);

      doc.setTextColor(15, 23, 42);
      y = 156;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(15);
      doc.text('What Is AERA?', margin, y);
      y += 24;

      y = drawParagraph(
        'AERA is an emergency preparedness and response application that helps people, families, community organizations, and emergency teams work together.',
        y,
      );
      y += 10;
      y = drawParagraph(
        'You can use AERA to prepare before an emergency, ask for help when something happens, receive important updates, and find nearby services and events.',
        y,
      );

      const sections = [
        {
          title: 'What Can You Do with AERA?',
          bullets: [
            'Create an emergency plan for your household.',
            'Save emergency contacts and important safety information.',
            'Keep track of food, water, medicine, and other emergency supplies.',
            'Report an emergency or request help.',
            'Find shelters and public community events.',
            'Connect with a trusted community organization using an access code.',
            'Receive alerts and updates from your organization.',
            "Request assistance through AERA's G.A.P. support program.",
            'Manage your privacy, consent, profile, and account settings.',
          ],
        },
        {
          title: 'Why It Matters',
          bullets: [
            'Families can prepare before an emergency happens.',
            'People can quickly explain what assistance they need.',
            'Trusted organizations can support their communities.',
            'Emergency teams can understand where help may be needed.',
            'Communities can communicate and recover more effectively.',
          ],
        },
        {
          title: 'Who Uses It',
          bullets: [
            'Individuals, families, and community members.',
            'Churches, food banks, nonprofits, and community organizations.',
            'Emergency managers and first responders.',
            'State, county, and local public agencies.',
            'Organizations helping with supplies, deliveries, and recovery.',
          ],
        },
      ];

      for (const section of sections) {
        if (y > pageHeight - 120) {
          doc.addPage();
          y = 64;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.text(section.title, margin, y);
        y += 18;

        for (const bullet of section.bullets) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(11);
          const lines = doc.splitTextToSize(`• ${bullet}`, contentWidth - 12);
          const bulletHeight = lines.length * 16 + 4;
          if (y + bulletHeight > pageHeight - 54) {
            doc.addPage();
            y = 64;
          }
          doc.text(lines, margin + 8, y);
          y += bulletHeight;
        }
        y += 10;
      }

      if (y > pageHeight - 96) {
        doc.addPage();
        y = 64;
      }

      doc.setDrawColor(203, 213, 225);
      doc.line(margin, y, pageWidth - margin, y);
      y += 22;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      const closingLines = doc.splitTextToSize(
        'AERA gives each person the tools they need based on their responsibilities, while keeping essential features simple and easy to find.',
        contentWidth,
      );
      doc.text(closingLines, margin, y);

      doc.save('About-AERA.pdf');
    } catch (downloadError) {
      console.error('About AERA PDF export failed', downloadError);
      setError('Unable to download the About Aera PDF right now.');
    } finally {
      setIsDownloadingAbout(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col p-6 animate-fade-in pb-safe justify-center max-w-sm mx-auto w-full">
      <div className="text-center mb-8">
        <div className="w-16 h-16 bg-brand-100 rounded-full flex items-center justify-center mx-auto mb-4 text-brand-700 border border-brand-200">
          <LogIn size={32} />
        </div>
        <h1 className="text-2xl font-bold text-slate-900">{t('login.welcome')}</h1>
        <p className="text-slate-600 font-medium">{t('login.subtitle')}</p>
      </div>

      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm space-y-4">
        <h2 className="text-sm font-bold text-slate-700 uppercase">Email Login</h2>
        {pendingCommunityId && (
          <div className="flex items-start gap-2 text-sm text-emerald-700 bg-emerald-50 p-3 rounded-lg border border-emerald-200">
            <HelpCircle size={16} className="mt-0.5 shrink-0" />
            <span>You are joining {pendingCommunityName}. This link will connect your account to Community ID {pendingCommunityId} after sign in or signup.</span>
          </div>
        )}
        <Input 
          label="Email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="border-slate-300"
          leftIcon={<Mail size={16} />}
        />
        <Input
          label="Password"
          type="password"
          placeholder="Your password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="border-slate-300"
          leftIcon={<KeyRound size={16} />}
        />
        {error && (
          <div className="flex items-start gap-2 text-sm text-red-600 bg-red-50 p-3 rounded-lg">
            <AlertOctagon size={16} className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {info && (
          <div className="flex items-start gap-2 text-sm text-emerald-700 bg-emerald-50 p-3 rounded-lg">
            <HelpCircle size={16} className="mt-0.5 shrink-0" />
            <span>{info}</span>
          </div>
        )}
        <Button 
          fullWidth 
          size="lg" 
          onClick={handleLogin}
          className="font-bold shadow-md"
          disabled={!email || !password || isLoggingIn || isAppleSigningIn}
        >
          {isLoggingIn ? 'Signing in…' : t('login.btn')}
        </Button>
        {isNativeAppleLogin() && (
          <button type="button" onClick={handleAppleLogin}
            disabled={isLoggingIn || isAppleSigningIn}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-black px-4 font-semibold text-white disabled:opacity-50">
            <span aria-hidden="true" className="text-xl"></span>
            {isAppleSigningIn ? 'Signing in…' : 'Sign in with Apple'}
          </button>
        )}
        <Button fullWidth variant="secondary" size="sm" onClick={() => setShowAbout(value => !value)}>
          <HelpCircle size={16} className="mr-2" /> {showAbout ? 'Close About Aera' : 'About Aera'}
        </Button>
        {showAbout && (
          <section aria-label="About Aera" className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm leading-6 text-slate-700">
            <h2 className="text-lg font-bold text-slate-900">About AERA</h2>
            <p className="font-medium">Accelerated Emergency Response Application</p>
            <p className="mt-2">AERA helps individuals, families, community organizations and emergency teams prepare, connect and recover.</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Build household emergency plans and track essential supplies.</li>
              <li>Save emergency contacts and important safety information.</li>
              <li>Find community services, shelters, events and assistance.</li>
              <li>Report incidents, request assistance and receive trusted community updates.</li>
            </ul>
            <p className="mt-3 font-semibold">AERA is not a substitute for 911.</p>
            {!Capacitor.isNativePlatform() && (
              <Button fullWidth variant="secondary" size="sm" onClick={handleAboutAeraDownload} disabled={isDownloadingAbout}>
                <FileDown size={16} className="mr-2" /> {isDownloadingAbout ? 'Preparing PDF…' : 'Download About AERA PDF'}
              </Button>
            )}
          </section>
        )}
        <button className="text-sm text-brand-600 font-semibold underline" onClick={() => setShowReset(!showReset)}>
          Forgot password?
        </button>
        {showReset && (
          <div className="space-y-3 border border-slate-200 rounded-lg p-3 bg-slate-50">
            {isRecovery ? (
              <>
                <Input
                  label="New Password"
                  type="password"
                  placeholder="New password"
                  value={recoveryPassword}
                  onChange={(e) => setRecoveryPassword(e.target.value)}
                />
                <Button
                  size="sm"
                  onClick={async () => {
                    setError('');
                    setInfo('');
                    try {
                      setIsResetting(true);
                      const { error: updateError } = await supabase.auth.updateUser({ password: recoveryPassword });
                      if (updateError) throw updateError;
                      setInfo('Password updated. You can log in now.');
                      setIsRecovery(false);
                      setShowReset(false);
                      setRecoveryPassword('');
                      await supabase.auth.signOut({ scope: 'local' });
                      window.history.replaceState({}, document.title, window.location.pathname);
                    } catch (e: any) {
                      setError(e?.message || 'Password reset failed');
                    } finally {
                      setIsResetting(false);
                    }
                  }}
                  disabled={!recoveryPassword}
                >
                  {isResetting ? 'Saving…' : 'Set new password'}
                </Button>
              </>
            ) : (
              <>
                <Input 
                  label="Email for reset"
                  placeholder="you@example.com"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                />
                <Button 
                  size="sm"
                  onClick={async () => {
                    setError('');
                    setInfo('');
                    try {
                      setIsResetting(true);
                      const normalizedResetEmail = String(resetEmail || '').trim().toLowerCase();
                      await StorageService.requestPasswordReset(normalizedResetEmail);
                      setInfo('Check your email to reset your password.');
                    } catch (e: any) {
                      const message = String(e?.message || '').toLowerCase();
                      if (message.includes('rate') && message.includes('limit')) {
                        setError('Too many reset requests. Please wait a few minutes and try again.');
                      } else {
                        setError(e?.message || 'Reset request failed');
                      }
                    } finally {
                      setIsResetting(false);
                    }
                  }}
                  disabled={!resetEmail || isResetting}
                >
                  {isResetting ? 'Sending…' : 'Send reset email'}
                </Button>
              </>
            )}
          </div>
        )}
      </div>


      <div className="mt-8 text-center">
        {organizationCodeIntent && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-left">
            <p className="text-sm font-bold text-emerald-900">Community access code saved</p>
            <p className="mt-1 text-xs text-emerald-800">
              {pendingOrganizationCode ? `Code ${pendingOrganizationCode} is ready. ` : ''}
              Sign in, or create a verified account, to activate the funded seat.
            </p>
          </div>
        )}
        <p className="text-slate-600">{t('login.no_account')}</p>
        <Button variant="ghost" onClick={() => setView('REGISTRATION')} className="text-brand-700 font-bold hover:bg-brand-50 mt-1">
          {t('login.create')}
        </Button>
      </div>
    </div>
  );
};

