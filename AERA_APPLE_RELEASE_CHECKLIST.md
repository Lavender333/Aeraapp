# Apple login, About AERA, and free-month release checklist

- About AERA opens an in-app information panel even before login; the existing PDF download remains available in web browsers.
- Sign in with Apple uses a native authorization sheet and a one-time hashed nonce. Supabase validates the identity token.
- App Store Connect product: `com.aera.emergencyresponse.monthly`, auto-renewing monthly, current documented U.S. price $2.99. StoreKit supplies the actual localized price.
- Configure an introductory Free Trial of one month in App Store Connect. This is a calendar month, rather than exactly 30 days. Eligible users must explicitly approve Apple's subscription purchase sheet before the trial starts; Apple renews at the regular price unless canceled.
- Enable Sign in with Apple for bundle ID `com.aera.emergencyresponse` in Apple Developer and regenerate signing profiles as needed.
- Enable the Apple provider in Supabase Authentication and include the iOS bundle ID among its client IDs. Native sign-in does not require a web OAuth redirect; a separate web configuration is needed for browser Apple login.
- Before release, test the current production scheme through TestFlight: new and returning Apple sign-in, Hide My Email, cancellation, onboarding, organization access, email login, intro eligibility, purchase approval, renewal, cancellation and restoration.
- Verify Apple account-deletion and token-revocation behavior for Apple-linked users before App Review.
- Source changes alone do not configure external providers, activate production billing, or deploy an iOS build. Do not publish Apple credentials.
