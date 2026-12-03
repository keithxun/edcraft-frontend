import { useId, useState } from "react";
import { AlertCircle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getAuthoringErrorMessage, isStaleArtifactError } from "../errors";
import { formatDate } from "../format";
import { getApprovalBlockers, isApproved } from "../getApprovalBlockers";
import { useDecideAuthoringApproval } from "../hooks/useAiAuthoring";
import { statusView } from "../status";
import type { ApprovalDecision, AuthoringReview } from "../types";

const MAX_NOTE_LENGTH = 2000;

const APPROVAL_BLOCKER_ID = "approval-blocker";

interface ApprovalControlsProps {
    jobId: string;
    review: AuthoringReview;
    canApprove: boolean;
    hasWordingReviewReceipt: boolean;
    onStaleArtifact: () => void;
}

export function ApprovalControls({
    jobId,
    review,
    canApprove,
    hasWordingReviewReceipt,
    onStaleArtifact,
}: ApprovalControlsProps) {
    const confirmationId = useId();
    const missingCalculationId = useId();
    const [actionError, setActionError] = useState<string | null>(null);
    const [showReject, setShowReject] = useState(false);
    const [rejectionNote, setRejectionNote] = useState("");
    const [wordingConfirmed, setWordingConfirmed] = useState(false);
    const approved = isApproved(review);
    const requiresWordingReview = review.requires_wording_review === true;
    const approval = review.approval?.artifact_sha256 === review.artifact_sha256 &&
        (approved || review.approval?.decision === "rejected")
        ? review.approval
        : null;
    const missingCalculation = requiresWordingReview && !hasWordingReviewReceipt;
    const needsWordingConfirmation = requiresWordingReview && (!wordingConfirmed || missingCalculation);
    const approvalMutation = useDecideAuthoringApproval();
    const [blocker] = getApprovalBlockers(review);
    const describedBy = !canApprove && blocker ? APPROVAL_BLOCKER_ID
        : missingCalculation ? missingCalculationId : undefined;

    const decide = (decision: ApprovalDecision, note: string | null = null) => {
        if (!review.artifact_sha256 || !canApprove || approvalMutation.isPending) return;
        if (decision === "approved" && needsWordingConfirmation) return;
        setActionError(null);
        approvalMutation.mutate(
            {
                jobId,
                input: {
                    artifact_sha256: review.artifact_sha256,
                    decision,
                    note,
                    ...(requiresWordingReview && decision === "approved" ? { wording_reviewed: true } : {}),
                },
            },
            {
                onSuccess: () => {
                    setShowReject(false);
                    setRejectionNote("");
                    setWordingConfirmed(false);
                },
                onError: (error) => {
                    if (isStaleArtifactError(error)) {
                        onStaleArtifact();
                    }
                    setActionError(
                        getAuthoringErrorMessage(
                            error,
                            "The review decision could not be saved.",
                        ),
                    );
                },
            },
        );
    };

    return (
        <section aria-labelledby="approval-heading" className="space-y-3">
            <h2 id="approval-heading" className="font-medium">
                Review decision
            </h2>

            {requiresWordingReview && (
                <p className="text-sm font-medium">
                    {approved
                        ? "Wording approved"
                        : "Wording review required"}
                </p>
            )}

            {missingCalculation && !approved && (
                <Alert id={missingCalculationId}>
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    <AlertTitle>Checked calculation unavailable</AlertTitle>
                    <AlertDescription>Load a sample with the checked calculation before confirming the wording.</AlertDescription>
                </Alert>
            )}

            {approval && (
                <div
                    className={cn(
                        "rounded-md border p-3 text-sm",
                        approval.decision === "approved"
                            ? "border-success/40 bg-success/10"
                            : "border-destructive/40 bg-destructive/10",
                    )}
                >
                    <p>
                        {statusView(approval.decision).label} on{" "}
                        {formatDate(approval.decided_at)}
                    </p>
                    {approval.note && <p className="mt-1">Note: {approval.note}</p>}
                </div>
            )}

            {approval && review.artifact_sha256 && (
                <p className="text-xs text-muted-foreground">
                    {statusView(approval.decision).label} version{" "}
                    <code
                        className="font-mono"
                        title={review.artifact_sha256}
                    >
                        {review.artifact_sha256.slice(0, 12)}…
                    </code>{" "}
                    ·{" "}
                    <a
                        href="#technical-details"
                        className="underline underline-offset-2"
                    >
                        Technical details
                    </a>
                </p>
            )}

            {!canApprove && blocker && (
                <p id={APPROVAL_BLOCKER_ID} className="text-sm text-muted-foreground">
                    {blocker}
                </p>
            )}

            {actionError && (
                <Alert variant="destructive" role="alert">
                    <AlertCircle className="h-4 w-4" />
                    <AlertTitle>Decision not saved</AlertTitle>
                    <AlertDescription>{actionError}</AlertDescription>
                </Alert>
            )}

            {showReject ? (
                <div className="space-y-2 rounded-md border p-3">
                    <Label htmlFor="rejection-note">Reason (optional)</Label>
                    <Textarea
                        id="rejection-note"
                        value={rejectionNote}
                        onChange={(event) => setRejectionNote(event.target.value)}
                        maxLength={MAX_NOTE_LENGTH}
                        rows={3}
                        autoFocus
                        placeholder="Why are you rejecting this version?"
                        disabled={approvalMutation.isPending}
                    />
                    <p className="text-xs text-muted-foreground">
                        Shown with the decision and kept with this version.
                    </p>
                    <div className="flex gap-2">
                        <Button
                            type="button"
                            variant="destructive"
                            className="flex-1"
                            onClick={() =>
                                decide("rejected", rejectionNote.trim() || null)
                            }
                            disabled={approvalMutation.isPending}
                        >
                            {approvalMutation.isPending && (
                                <Loader2
                                    className="h-4 w-4 animate-spin"
                                    aria-hidden="true"
                                />
                            )}
                            Confirm rejection
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            onClick={() => {
                                setShowReject(false);
                                setRejectionNote("");
                            }}
                            disabled={approvalMutation.isPending}
                        >
                            Cancel
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="space-y-2">
                    {requiresWordingReview && approval?.decision !== "approved" && (
                        <div className="flex items-start gap-2 py-1">
                            <Checkbox
                                id={confirmationId}
                                className="mt-0.5"
                                checked={wordingConfirmed}
                                onCheckedChange={(checked) => setWordingConfirmed(checked === true)}
                                disabled={!canApprove || missingCalculation || approvalMutation.isPending}
                            />
                            <Label htmlFor={confirmationId} className="text-sm leading-snug font-normal">
                                I confirm the wording matches the checked calculation, including the givens, assumptions and target.
                            </Label>
                        </div>
                    )}
                    {approval?.decision !== "approved" && (
                        <Button
                            type="button"
                            variant="success"
                            className="w-full"
                            onClick={() => decide("approved")}
                            disabled={!canApprove || needsWordingConfirmation || approvalMutation.isPending}
                            aria-describedby={describedBy}
                        >
                            {approvalMutation.isPending && (
                                <Loader2
                                    className="h-4 w-4 animate-spin"
                                    aria-hidden="true"
                                />
                            )}
                            {requiresWordingReview ? "Approve template" : "Approve question"}
                        </Button>
                    )}
                    {approval?.decision !== "rejected" && (
                        <Button
                            type="button"
                            variant="destructive"
                            className="w-full"
                            onClick={() => {
                                setActionError(null);
                                setShowReject(true);
                            }}
                            disabled={!canApprove || approvalMutation.isPending}
                        >
                            {requiresWordingReview ? "Reject template" : "Reject question"}
                        </Button>
                    )}
                </div>
            )}
            <p className="text-xs text-muted-foreground">
                {requiresWordingReview
                    ? "Approval covers this template version and the variants it generates."
                    : "Approval applies to this exact version."}
            </p>
        </section>
    );
}
