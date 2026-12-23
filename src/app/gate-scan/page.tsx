"use client"

import { useState } from "react"
import { useSession } from "@/hooks/use-session"
import { MainLayout } from "@/components/layout/main-layout"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { GateScanner } from "@/components/gate-scanner"
import { QrCode } from "lucide-react"

export default function GateScanPage() {
  const { session } = useSession()
  const [matchId, setMatchId] = useState("")
  const [scanned, setScanned] = useState(false)

  const canScan = Boolean(session?.permissions.includes("distribution:read"))

  if (!canScan) {
    return (
      <MainLayout>
        <Card className="max-w-md mx-auto mt-12">
          <CardHeader>
            <CardTitle>Access unavailable</CardTitle>
          </CardHeader>
          <CardContent>
            <Alert variant="destructive">
              <AlertTitle>Gate scan permission required</AlertTitle>
              <AlertDescription>Your account does not have permission to scan tickets at the gate.</AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </MainLayout>
    )
  }

  return (
    <MainLayout>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold">Gate Scan</h1>
            <p className="text-muted-foreground">Scan ticket QR codes at the gate to verify entry.</p>
          </div>
          <Button variant="outline" onClick={() => setScanned(false)}>
            <QrCode className="mr-2 h-4 w-4" /> New Session
          </Button>
        </div>

        {!scanned ? (
          <Card className="max-w-md mx-auto">
            <CardHeader>
              <CardTitle>Select Match</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-2">
                <Label htmlFor="matchId">Match</Label>
                <Input
                  id="matchId"
                  placeholder="Enter match ID"
                  value={matchId}
                  onChange={(e) => setMatchId(e.target.value)}
                  disabled={Boolean(matchId)}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Scan the match QR code or type the match ID to begin gate verification.
              </p>
              <Button
                className="w-full"
                disabled={!matchId || scanned}
                onClick={() => setScanned(true)}
              >
                Start Gate Scan
              </Button>
            </CardContent>
          </Card>
        ) : (
          <GateScanner matchId={matchId} location="Gate A" />
        )}
      </div>
    </MainLayout>
  )
}