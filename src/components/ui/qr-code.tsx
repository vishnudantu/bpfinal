import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QRCodeProps {
  data: string;
  size?: number;
  className?: string;
}

export function QRCodeComponent({ data, size = 200, className = '' }: QRCodeProps) {
  const [qrCodeUrl, setQrCodeUrl] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const generateQRCode = async () => {
      try {
        setIsLoading(true);
        const url = await QRCode.toDataURL(data);
        setQrCodeUrl(url);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to generate QR code');
      } finally {
        setIsLoading(false);
      }
    };

    if (data) {
      generateQRCode();
    }
  }, [data]);

  if (isLoading) {
    return (
      <div className={`flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
        <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !qrCodeUrl) {
    return (
      <div className={`flex items-center justify-center ${className}`} style={{ width: size, height: size }}>
        <span className="text-sm text-destructive">{error || 'QR code generation failed'}</span>
      </div>
    );
  }

  return (
    <img
      src={qrCodeUrl}
      alt="QR Code"
      className={`border rounded-lg p-2 bg-white ${className}`}
      width={size}
      height={size}
    />
  );
}