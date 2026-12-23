import { useState, useEffect, useRef } from 'react';

interface TOTPInputProps {
  onChange?: (value: string) => void;
  value?: string;
  className?: string;
}

export function TOTPInput({ onChange, value = '', className = '' }: TOTPInputProps) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const inputsRef = useRef<(HTMLInputElement | null)[]>([]);

  // Initialize digits from value prop
  useEffect(() => {
    if (value && value.length === 6) {
      setDigits(value.split(''));
    }
  }, [value]);

  // Handle digit input
  const handleDigitChange = (index: number, digit: string) => {
    if (!/^[0-9]$/.test(digit) && digit !== '') return;

    const newDigits = [...digits];
    newDigits[index] = digit;
    setDigits(newDigits);

    // Move to next input if digit was entered
    if (digit && index < 5) {
      inputsRef.current[index + 1]?.focus();
    }

    // Notify parent of change
    const newValue = newDigits.join('');
    if (onChange && newValue.length === 6) {
      onChange(newValue);
    }
  };

  // Handle backspace
  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      e.preventDefault();
      inputsRef.current[index - 1]?.focus();
      inputsRef.current[index - 1]?.select();
      handleDigitChange(index - 1, '');
    }
  };

  return (
    // The group is named as a whole; each box is named by its position.
    <div className={`flex gap-2 ${className}`} role="group" aria-label="Six-digit verification code">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={el => { inputsRef.current[index] = el }}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={1}
          value={digit}
          onChange={e => handleDigitChange(index, e.target.value)}
          onKeyDown={e => handleKeyDown(index, e)}
          // Each box takes an equal share of the row, so six fit on a narrow screen.
          className="h-12 min-w-0 flex-1 text-center text-lg font-mono border border-input rounded-md focus:outline-none focus:ring-2 focus:ring-ring focus:border-transparent transition-colors"
          aria-label={`Digit ${index + 1}`}
        />
      ))}
    </div>
  );
}