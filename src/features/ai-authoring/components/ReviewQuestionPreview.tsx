import { useEffect, useId, useState } from "react";
import { AlertCircle, Loader2, RefreshCw, Shuffle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getAuthoringErrorMessage, isStaleArtifactError } from "../errors";
import { useAuthoringPreview } from "../hooks/useAiAuthoring";
import type { ReviewCasePreview, ReviewTemplate } from "../types";
import { MAX_SEED } from "../validation";
import { CheckedCalculation } from "./CheckedCalculation";
import { PreviewQuestion } from "./PreviewQuestion";
import { getCalculationReview } from "./questionPayload";
import { TemplateQuestionPreview } from "./TemplateQuestionPreview";

interface ReviewQuestionPreviewProps {
    jobId: string;
    /** Authoring domain from the review request; preview and template use it. */
    domain: string;
    artifactSha256: string | null | undefined;
    draftTemplate?: ReviewTemplate | null;
    showingDraft?: boolean;
    wordingExample?: ReviewCasePreview;
    expectsCalculation?: boolean;
    onCalculationAvailabilityChange?: (artifactSha256: string, available: boolean) => void;
    onStaleArtifact: () => void;
}

export function ReviewQuestionPreview({
    jobId,
    domain,
    artifactSha256,
    draftTemplate,
    showingDraft = false,
    wordingExample,
    expectsCalculation = false,
    onCalculationAvailabilityChange,
    onStaleArtifact,
}: ReviewQuestionPreviewProps) {
    const headingId = useId();
    const initialSeed = wordingExample?.seed ?? 0;
    const [previewSeed, setPreviewSeed] = useState(initialSeed);
    const snapshot = previewSeed === initialSeed ? wordingExample : undefined;
    const previewQuery = useAuthoringPreview(jobId, snapshot ? null : artifactSha256, previewSeed);
    const preview = previewQuery.data;
    const question = snapshot
        ? {
            question: snapshot.question,
            choices: snapshot.choices ?? [],
            correct_index: snapshot.choices?.indexOf(snapshot.answer) ?? -1,
            answer: snapshot.answer,
            authored_wording: true,
            calculation_review: snapshot.calculation_review,
        }
        : preview?.question;
    const calculation = getCalculationReview(question);
    const checksCalculation = expectsCalculation || Boolean(calculation);
    const stalePreview = Boolean(
        checksCalculation && preview && preview.artifact_sha256 !== artifactSha256,
    );
    const incompleteCalculationPreview = Boolean(
        checksCalculation && preview && (preview.seed !== previewSeed || !calculation),
    );
    const previewFailed = previewQuery.isError || stalePreview || incompleteCalculationPreview;
    const calculationAvailable = Boolean(calculation && !previewFailed);

    useEffect(() => {
        if (artifactSha256) onCalculationAvailabilityChange?.(artifactSha256, calculationAvailable);
    }, [artifactSha256, calculationAvailable, onCalculationAvailabilityChange, previewSeed]);

    const randomize = () => {
        if (artifactSha256) onCalculationAvailabilityChange?.(artifactSha256, false);
        setPreviewSeed((current) => {
            if (MAX_SEED <= 0) return current;
            const next = Math.floor(Math.random() * (MAX_SEED + 1));
            return next === current ? (next + 1) % (MAX_SEED + 1) : next;
        });
    };

    return (
        <Card role="region" aria-labelledby={headingId}>
            <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle as="h2" id={headingId}>Example question</CardTitle>
                    <div className="flex flex-wrap items-center gap-2">
                        {showingDraft && draftTemplate && (
                            <Badge variant="destructive">Draft · checks failed</Badge>
                        )}
                        {artifactSha256 && (
                            <span className="text-xs text-muted-foreground">
                                Seed {previewSeed}
                            </span>
                        )}
                        {artifactSha256 && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={randomize}
                                disabled={previewQuery.isFetching}
                            >
                                <Shuffle className="h-4 w-4" aria-hidden="true" />
                                Randomize
                            </Button>
                        )}
                    </div>
                </div>
            </CardHeader>
            <CardContent className="space-y-4">
                {!artifactSha256 && !draftTemplate && (
                    <p className="text-sm text-muted-foreground">
                        A sample is available after the question has been checked.
                    </p>
                )}

                {!artifactSha256 && draftTemplate && (
                    <>
                        {showingDraft && (
                            <p className="text-sm text-muted-foreground">
                                This draft did not pass technical checks. Inspect it, then retry
                                with a revised request or another model.
                            </p>
                        )}
                        <TemplateQuestionPreview template={draftTemplate} domain={domain} />
                    </>
                )}

                {artifactSha256 && !snapshot && previewQuery.isPending && (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                        Loading sample…
                    </p>
                )}

                {artifactSha256 && previewFailed && (
                    <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertTitle>Sample could not be loaded</AlertTitle>
                        <AlertDescription className="space-y-2">
                            <p>
                                {stalePreview
                                    ? "The checked question changed. Review the latest version."
                                    : getAuthoringErrorMessage(
                                        previewQuery.error,
                                        incompleteCalculationPreview
                                            ? "This sample did not include the expected checked calculation."
                                            : "The sample question could not be loaded.",
                                    )}
                            </p>
                            <div className="flex flex-wrap gap-2">
                                {stalePreview || isStaleArtifactError(previewQuery.error) ? (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={onStaleArtifact}
                                    >
                                        <RefreshCw className="h-4 w-4" />
                                        Refresh evidence
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="outline"
                                        onClick={() => void previewQuery.refetch()}
                                    >
                                        <RefreshCw className="h-4 w-4" />
                                        Retry sample
                                    </Button>
                                )}
                            </div>
                        </AlertDescription>
                    </Alert>
                )}

                {artifactSha256 && question && !previewFailed && (
                    <>
                        <PreviewQuestion
                            key={previewSeed}
                            instance={question}
                            domain={domain}
                            headingLevel="h3"
                            variant="review"
                        />
                        {calculation && <CheckedCalculation calculation={calculation} />}
                    </>
                )}
            </CardContent>
        </Card>
    );
}
