"use client"

import { useEffect, useState } from "react"
import { AlertCircle } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { postLifecycle } from "./client"
import { approvalDecisionError, type ApprovalAction } from "./rules"
import type { ApprovalStepRecord } from "./types"

interface DecisionDialogProps {
  step: ApprovalStepRecord | null
  action: ApprovalAction
  open: boolean
  onOpenChange: (open: boolean) => void
  onDecided: () => Promise<void>
}

const titles: Record<ApprovalAction, string> = {
  APPROVE: "Approve request",
  PARTIAL: "Record partial approval",
  REJECT: "Reject request",
  RETURN: "Return for clarification",
}

type CategoryStock = { id: string; complimentaryStock: number; purchaseStock: number }

export function ApprovalDecisionDialog({ step, action, open, onOpenChange, onDecided }: DecisionDialogProps) {
  const [revising, setRevising] = useState(false)
  const [ticketType, setTicketType] = useState<"COMPLIMENTARY" | "PURCHASE">("COMPLIMENTARY")
  const [remarks, setRemarks] = useState("")
  const [confidentialRemarks, setConfidentialRemarks] = useState("")
  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [availability, setAvailability] = useState<Record<string, CategoryStock>>({})

  useEffect(() => {
    if (!step || !open) return
    let active = true
    setAvailability({})
    fetch(`/api/availability?matchId=${encodeURIComponent(step.request.match.id)}`, { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { categories?: CategoryStock[] }) => {
        const map: Record<string, CategoryStock> = {}
        for (const row of body.categories || []) map[row.id] = row
        if (active) setAvailability(map)
      })
      .catch(() => {})
    setRevising(false)
    setTicketType(step.request.preferredType === "PURCHASE" ? "PURCHASE" : "COMPLIMENTARY")
    setQuantities({})
    setRemarks("")
    setConfidentialRemarks("")
    setError(null)
    return () => { active = false }
  }, [action, open, step])

  if (!step) return null
  const isFullApproval = action === "APPROVE"
  const isApproval = isFullApproval || action === "PARTIAL"
  const decisionQuantities = Object.fromEntries(step.request.items.map((item) => [
    item.id,
    revising ? quantities[item.id] ?? item.requestedQuantity
      : isFullApproval ? item.requestedQuantity : quantities[item.id] ?? item.approvedQuantity,
  ]))
  const needsRemarks = revising || !isApproval || !step.quickApproval
  const submitLabel = revising ? "Save revision" : titles[action]

  function changeRevisionMode() {
    setRevising((current) => !current)
    setQuantities({})
    setRemarks("")
    setError(null)
  }

  const quantityError = approvalDecisionError(action, step.request.items, decisionQuantities)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!step) return
    if (needsRemarks && !remarks.trim()) return setError(revising ? "A revision reason is required." : "Remarks are required for this decision.")
    if (!revising && quantityError) return setError(quantityError)
    setSubmitting(true)
    setError(null)
    try {
      await postLifecycle("/api/approvals", revising ? {
        stepId: step.id,
        requestVersion: step.request.version,
        action: "REVISE",
        reason: remarks.trim(),
        ticketType,
        items: step.request.items.map((item) => ({ requestItemId: item.id, requestedQuantity: decisionQuantities[item.id] })),
      } : {
        stepId: step.id,
        requestVersion: step.request.version,
        action,
        remarks: remarks.trim(),
        ...(confidentialRemarks.trim() ? { confidentialRemarks: confidentialRemarks.trim() } : {}),
        ...(isApproval ? { items: step.request.items.map((item) => ({ requestItemId: item.id, approvedQuantity: decisionQuantities[item.id] })) } : {}),
      })
      onOpenChange(false)
      await onDecided()
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : "Unable to record the decision.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!submitting) onOpenChange(value) }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{revising ? "Revise requested tickets" : titles[action]}</DialogTitle>
          <DialogDescription>{step.request.requestNumber} · {step.request.requester.fullName} · {step.name}</DialogDescription>
        </DialogHeader>
        <form id="approval-decision-form" className="space-y-5" onSubmit={submit}>
          {isApproval && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm">Requested ticket type: {step.request.preferredType === "PURCHASE" ? "Purchase" : "Complimentary"}</p>
              <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={changeRevisionMode}>
                {revising ? "Back to approval" : "Revise request"}
              </Button>
            </div>
          )}
          {revising && (
            <div className="space-y-2">
              <fieldset disabled={submitting}>
                <legend className="mb-2 text-sm font-medium">Revised ticket type</legend>
                <div className="flex flex-wrap gap-2">
                  {(["COMPLIMENTARY", "PURCHASE"] as const).map((purpose) => (
                    <label key={purpose} className="flex cursor-pointer items-center gap-2 rounded-md border px-4 py-2">
                      <input type="radio" name="revision-ticket-type" value={purpose}
                        checked={ticketType === purpose} onChange={() => setTicketType(purpose)} />
                      {purpose === "PURCHASE" ? "Purchase" : "Complimentary"}
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="text-sm text-muted-foreground">Saving restarts approval. Stock and quota are checked when final approval is submitted.</p>
            </div>
          )}
          {isApproval && (
            <fieldset className="space-y-3">
              <legend className="text-sm font-semibold">{revising ? "Revised requested quantities" : "Approved quantities"}</legend>
              {isFullApproval && !revising && <p className="text-sm text-muted-foreground">Full approval includes every requested ticket. To approve fewer, use Partial if this approval step allows it.</p>}
              {step.request.items.map((item, index) => (
                <div key={item.id} className="grid gap-2 rounded-md border p-3 sm:grid-cols-[1fr_140px] sm:items-end">
                  <div>
                    <Label htmlFor={`approved-${item.id}`}>{item.ticketCategory?.displayName ?? `Request item ${index + 1}`}</Label>
                    <p className="mt-1 text-xs text-muted-foreground">Requested {item.requestedQuantity} · Previously approved {item.approvedQuantity}</p>
                    {item.ticketCategory && availability[item.ticketCategory.id] && <p className="mt-1 text-xs text-muted-foreground">
                      Category stock before stand and quota checks: {availability[item.ticketCategory.id].complimentaryStock} Complimentary / {availability[item.ticketCategory.id].purchaseStock} Purchase
                    </p>}
                  </div>
                  <Input
                    id={`approved-${item.id}`}
                    type="number"
                    min={revising ? 1 : item.approvedQuantity}
                    max={revising ? 1000000 : item.requestedQuantity}
                    step={1}
                    required
                    readOnly={isFullApproval && !revising}
                    value={Number.isNaN(decisionQuantities[item.id]) ? "" : decisionQuantities[item.id]}
                    onChange={(event) => setQuantities((current) => ({ ...current, [item.id]: event.target.valueAsNumber }))}
                    aria-describedby={isFullApproval || revising ? undefined : `approved-bounds-${item.id}`}
                  />
                  {!isFullApproval && !revising && <span id={`approved-bounds-${item.id}`} className="sr-only">Between {item.approvedQuantity} and {item.requestedQuantity}</span>}
                </div>
              ))}
            </fieldset>
          )}
          <div className="space-y-2">
            <Label htmlFor="decision-remarks">{revising ? "Revision reason" : needsRemarks ? "Remarks" : "Remarks (optional)"} {needsRemarks && <span className="text-destructive" aria-hidden="true">*</span>}</Label>
            <Textarea id="decision-remarks" required={needsRemarks} maxLength={2000} rows={3} value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Record the basis for this decision" />
          </div>
          {!revising && <div className="space-y-2">
            <Label htmlFor="decision-confidential">Confidential remarks <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Textarea id="decision-confidential" maxLength={2000} rows={2} value={confidentialRemarks} onChange={(event) => setConfidentialRemarks(event.target.value)} placeholder="Internal notes for the approval record" />
          </div>}
          {error && <Alert variant="destructive"><AlertCircle className="h-4 w-4" /><AlertDescription>{error}</AlertDescription></Alert>}
        </form>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button type="button" variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="submit" form="approval-decision-form" variant={action === "REJECT" ? "destructive" : "default"} disabled={submitting}>
            {submitting ? "Recording…" : submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
