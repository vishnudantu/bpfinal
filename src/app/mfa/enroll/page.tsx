'use client'

import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { formResolver } from '@/lib/validation/form-resolver';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Loader2 } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { QRCodeComponent } from '@/components/ui/qr-code';
import { TOTPInput } from '@/components/ui/totp-input';
import { AuthFallback, AuthShell } from '@/components/brand/auth-shell';
import { mfaProvisioningUri } from '@/lib/brand';

const enrollSchema = z.object({
  code: z.string().length(6, 'Verification code must be 6 digits'),
});

type EnrollForm = z.infer<typeof enrollSchema>;

export default function MFAEnrollPage() {
  return <React.Suspense fallback={<AuthFallback />}><MFAEnrollForm /></React.Suspense>;
}

function MFAEnrollForm() {
  const router = useRouter();
  const { toast } = useToast();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);

  const {
    register,
    formState: { errors },
  } = useForm<EnrollForm>({ resolver: formResolver(enrollSchema) });

  // Fetch MFA enrollment data on mount
  useEffect(() => {
    const fetchEnrollmentData = async () => {
      try {
        setIsLoading(true);
        const response = await fetch('/api/auth/mfa?path=enroll');

        if (!response.ok) {
          throw new Error('Failed to fetch MFA enrollment data');
        }

        const result = await response.json();

        if (!result.success) {
          throw new Error(result.error || 'Failed to fetch MFA enrollment data');
        }

        // Generate QR code data URL
        // The label shown for the entry in the authenticator app is the secret, as it has always been.
        const qrData = mfaProvisioningUri(result.data.secret, result.data.secret);
        setQrCodeUrl(qrData);
        setSecret(result.data.secret);
        setRecoveryCodes(result.data.recoveryCodes);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'An error occurred while fetching MFA data');
      } finally {
        setIsLoading(false);
      }
    };

    fetchEnrollmentData();
  }, []);

  const [totpCode, setTotpCode] = useState('');

  const onSubmit = async () => {
    if (totpCode.length !== 6) return;

    setIsLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: 'enable',
          code: totpCode,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || 'Failed to verify MFA code');
      }

      toast({
        title: 'MFA Enabled',
        description: 'Your account is now protected with two-factor authentication.',
      });

      // Redirect to profile or dashboard
      router.push('/profile');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'An error occurred while verifying MFA code');
    } finally {
      setIsLoading(false);
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: 'Copied!',
      description: 'The secret key has been copied to your clipboard.',
    });
  };

  return (
    <AuthShell
      title="Set up two-factor authentication"
      description="Add a second factor to your account. You will need an authenticator app."
    >
      {isLoading ? (
        <div className="flex flex-col items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
          <p className="mt-4 text-muted-foreground" role="status">Setting up your authenticator...</p>
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} className="space-y-6">
          {error && (
            <Alert variant="destructive" className="text-sm">
              <AlertTitle>Error</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-4">
            <div className="text-center">
              <h2 className="font-medium mb-2">Scan this QR code with your authenticator app</h2>
              {qrCodeUrl ? (
                <QRCodeComponent data={qrCodeUrl} size={200} />
              ) : (
                <div className="mx-auto w-40 h-40 bg-muted rounded-lg flex items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="code">Enter verification code</Label>
              <TOTPInput
                onChange={(value) => setTotpCode(value)}
                value={totpCode}
              />
              {errors.code && (
                <p className="text-sm text-destructive">{errors.code.message}</p>
              )}
            </div>

            {secret && (
              <div className="space-y-2">
                <Label htmlFor="manual-key">Manual setup key</Label>
                <div className="flex gap-2">
                  <Input
                    id="manual-key"
                    value={secret}
                    readOnly
                    className="font-mono text-sm"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyToClipboard(secret)}
                  >
                    Copy
                  </Button>
                </div>
              </div>
            )}

            {recoveryCodes.length > 0 && (
              <div className="space-y-2">
                <Label>Recovery codes</Label>
                <div className="bg-muted p-3 rounded-md text-sm font-mono">
                  {recoveryCodes.map((code, index) => (
                    <div key={index} className="mb-1">
                      {code}
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  Save these recovery codes in a secure place. They can be used to access your account if you lose your authenticator device.
                </p>
              </div>
            )}
          </div>

          <Button type="submit" className="w-full" size="lg" disabled={isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                Verifying...
              </>
            ) : (
              "Verify and Enable MFA"
            )}
          </Button>
        </form>
      )}

      <p className="mt-8 text-center text-sm text-muted-foreground">
        You&apos;ll need an authenticator app like Google Authenticator, Microsoft Authenticator, or Authy.
      </p>
    </AuthShell>
  );
}