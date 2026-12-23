import type { SVGProps } from "react"

/**
 * A stylised picture of what the application really shows an approver: one ticket request and
 * the chain of approval steps behind it. State names are the application's own; the four steps
 * carry the four accent colours, one each, in workflow order.
 *
 * It is a picture, not a control: `aria-hidden`, with its meaning given by the text beside it.
 */
const STEPS = [
  { name: "Desk verification", role: "Approval authority", colour: "var(--brand-cyan)", state: "Approved" },
  { name: "Coordinator review", role: "Department coordinator", colour: "var(--brand-violet)", state: "Approved" },
  { name: "Quota check", role: "Quota controller", colour: "var(--brand-orange)", state: "In progress" },
  { name: "Final approval", role: "Senior management", colour: "var(--brand-pink)", state: "Waiting" },
] as const

const CHECK = "M3.5 8.5l3 3 6-6.5"

export function RequestRecord(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 560 440"
      role="img"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {/* Card */}
      <rect x="0.5" y="0.5" width="559" height="439" rx="20" fill="#ffffff" stroke="#101021" strokeOpacity="0.12" />

      {/* Card header */}
      <rect x="1" y="1" width="558" height="52" rx="20" fill="#101021" />
      <rect x="1" y="33" width="558" height="20" fill="#101021" />
      <circle cx="30" cy="27" r="5" fill="#00AEED" />
      <text x="48" y="32" fill="#ffffff" fontSize="14" fontWeight="600" fontFamily="var(--font-inter), system-ui, sans-serif">Ticket request</text>
      <text x="530" y="32" textAnchor="end" fill="#ffffff" fillOpacity="0.6" fontSize="12" fontFamily="var(--font-inter), system-ui, sans-serif">REQ-2027-0142</text>

      {/* Request summary */}
      <text x="32" y="90" fill="#101021" fillOpacity="0.55" fontSize="11" fontWeight="600" letterSpacing="0.08em" fontFamily="var(--font-inter), system-ui, sans-serif">REQUESTED</text>
      <text x="32" y="116" fill="#101021" fontSize="20" fontWeight="600" fontFamily="var(--font-inter), system-ui, sans-serif">40 tickets · Pavilion stand</text>

      <g fontSize="12" fontFamily="var(--font-inter), system-ui, sans-serif">
        <text x="32" y="150" fill="#101021" fillOpacity="0.55">Complimentary</text>
        <text x="196" y="150" textAnchor="end" fill="#101021" fontWeight="600">24</text>
        <text x="240" y="150" fill="#101021" fillOpacity="0.55">Purchase</text>
        <text x="404" y="150" textAnchor="end" fill="#101021" fontWeight="600">16</text>
        <text x="448" y="150" fill="#101021" fillOpacity="0.55">Stock held</text>
        <text x="528" y="150" textAnchor="end" fill="#101021" fontWeight="600">40</text>
      </g>
      <line x1="32" y1="172" x2="528" y2="172" stroke="#101021" strokeOpacity="0.12" />

      {/* Approval chain */}
      <text x="32" y="202" fill="#101021" fillOpacity="0.55" fontSize="11" fontWeight="600" letterSpacing="0.08em" fontFamily="var(--font-inter), system-ui, sans-serif">APPROVAL CHAIN</text>

      {STEPS.map((step, index) => {
        const y = 230 + index * 46
        const done = index < 2
        return (
          <g key={step.name}>
            <circle cx="46" cy={y} r="11" fill={done ? step.colour : "#ffffff"} stroke={step.colour} strokeWidth="2.5" />
            {done ? (
              <path d={CHECK} transform={`translate(40 ${y - 11})`} stroke="#ffffff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            ) : index === 2 ? (
              <circle cx="46" cy={y} r="4.5" fill={step.colour} />
            ) : null}
            {index < STEPS.length - 1 && (
              <line x1="46" y1={y + 13} x2="46" y2={y + 33} stroke={step.colour} strokeOpacity={done ? 0.9 : 0.25} strokeWidth="2.5" />
            )}
            <text x="72" y={y - 1} fill="#101021" fontSize="14" fontWeight="600" fontFamily="var(--font-inter), system-ui, sans-serif">{step.name}</text>
            <text x="72" y={y + 15} fill="#101021" fillOpacity="0.5" fontSize="12" fontFamily="var(--font-inter), system-ui, sans-serif">{step.role}</text>
            <text x="528" y={y + 4} textAnchor="end" fill={done ? "#101021" : step.colour} fontSize="12" fontWeight="600" fontFamily="var(--font-inter), system-ui, sans-serif">{step.state}</text>
          </g>
        )
      })}
    </svg>
  )
}
