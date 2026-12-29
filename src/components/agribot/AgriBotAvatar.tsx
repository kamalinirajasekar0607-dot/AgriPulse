import React from 'react';

interface AgriBotAvatarProps {
  isSpeaking?: boolean;
  isListening?: boolean;
  size?: 'sm' | 'md' | 'lg';
}

export const AgriBotAvatar: React.FC<AgriBotAvatarProps> = ({
  isSpeaking = false,
  isListening = false,
  size = 'md',
}) => {
  const dim =
    size === 'sm' ? 'h-10 w-10' : size === 'lg' ? 'h-16 w-16' : 'h-14 w-14';

  return (
    <div
      className={`relative inline-flex shrink-0 items-center justify-center ${dim} ${
        !isSpeaking && !isListening ? 'agribot-float' : ''
      }`}
      aria-hidden="true"
    >
      {isListening && (
        <span className="agribot-listening-ring absolute inset-0 rounded-full border-2 border-emerald-400 bg-emerald-400/20" />
      )}

      <svg
        viewBox="0 0 120 120"
        className="h-full w-full drop-shadow-md"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="agriBodyGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#e2e8f0" />
          </linearGradient>
          <linearGradient id="agriGreenGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#34d399" />
            <stop offset="100%" stopColor="#059669" />
          </linearGradient>
          <linearGradient id="agriVisorGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f172a" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
        </defs>

        {/* Antenna stem & glowing sprout bulb */}
        <line
          x1="60"
          y1="14"
          x2="60"
          y2="26"
          stroke="#059669"
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle
          cx="60"
          cy="12"
          r="6"
          fill={isListening ? '#f43f5e' : '#34d399'}
          stroke="#065f46"
          strokeWidth="2"
        />

        {/* Side ear pods */}
        <rect x="14" y="42" width="10" height="22" rx="5" fill="url(#agriGreenGrad)" />
        <rect x="96" y="42" width="10" height="22" rx="5" fill="url(#agriGreenGrad)" />

        {/* Rounded 3D-style head */}
        <rect
          x="22"
          y="24"
          width="76"
          height="52"
          rx="22"
          fill="url(#agriBodyGrad)"
          stroke="#10b981"
          strokeWidth="3"
        />

        {/* Green cap accent */}
        <path
          d="M32 28 C44 19, 76 19, 88 28"
          fill="none"
          stroke="url(#agriGreenGrad)"
          strokeWidth="6"
          strokeLinecap="round"
        />

        {/* Face visor */}
        <rect
          x="31"
          y="34"
          width="58"
          height="32"
          rx="13"
          fill="url(#agriVisorGrad)"
        />

        {/* Expressive Eyes */}
        <g className={isSpeaking ? '' : 'agribot-blink'}>
          <ellipse
            cx="47"
            cy="47"
            rx="5"
            ry={isListening ? '6.5' : '5.5'}
            fill="#6ee7b7"
          />
          <circle cx="48.5" cy="45.2" r="1.8" fill="#ffffff" />

          <ellipse
            cx="73"
            cy="47"
            rx="5"
            ry={isListening ? '6.5' : '5.5'}
            fill="#6ee7b7"
          />
          <circle cx="74.5" cy="45.2" r="1.8" fill="#ffffff" />
        </g>

        {/* Friendly Mouth (animates when speaking) */}
        {isSpeaking ? (
          <rect
            x="52"
            y="55"
            width="16"
            height="6"
            rx="3"
            fill="#34d399"
            className="agribot-talk"
          />
        ) : (
          <path
            d="M51 56 Q60 63 69 56"
            fill="none"
            stroke="#34d399"
            strokeWidth="3"
            strokeLinecap="round"
          />
        )}

        {/* Body torso */}
        <rect
          x="34"
          y="78"
          width="52"
          height="32"
          rx="14"
          fill="url(#agriBodyGrad)"
          stroke="#10b981"
          strokeWidth="3"
        />

        {/* Cute arms */}
        <rect
          x="22"
          y="82"
          width="10"
          height="20"
          rx="5"
          fill="url(#agriGreenGrad)"
        />
        <rect
          x="88"
          y="82"
          width="10"
          height="20"
          rx="5"
          fill="url(#agriGreenGrad)"
        />

        {/* Leaf Emblem on chest */}
        <circle cx="60" cy="94" r="10" fill="#ecfdf5" stroke="#a7f3d0" strokeWidth="1.5" />
        <path
          d="M55 98 C55 91, 61 88, 66 88 C66 94, 62 99, 55 98 Z"
          fill="url(#agriGreenGrad)"
        />
        <path
          d="M55 98 L62 91"
          stroke="#ecfdf5"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
