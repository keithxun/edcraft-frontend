import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Loader2, RotateCcw, Sparkles } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
    Form,
    FormControl,
    FormDescription,
    FormField,
    FormItem,
    FormLabel,
    FormMessage,
} from "@/components/ui/form";
import { ROUTES } from "@/router/paths";
import { getAuthoringErrorMessage } from "../errors";
import { domainInfo, domainLabel } from "../domains";
import { capitalize } from "../format";
import { useCreateAuthoringJob, useJudgeCompatibility } from "../hooks/useAiAuthoring";
import {
    buildJudgeSelections,
    buildModelRequest,
    INHERIT_SOURCE,
    isInheritSource,
    parseModelSource,
    resolveModelSelection,
    resolveStoredJudgeSelection,
    resolveStoredModelSelection,
} from "../modelSelection";
import { createAuthoringSchema, type AuthoringFormValues } from "../authorFormSchema";
import type {
    AuthoringCapabilities,
    AuthoringDifficulty,
    AuthoringRetryPrefill,
    JudgeCompatibilityRequest,
    JudgeModelCompatibility,
} from "../types";
import type { MaterialAuthoringSelection } from "./MaterialsAuthoring";
import { ModelPickerField } from "./ModelPickerField";
import { SourceExcerpts } from "./SourceExcerpts";

const DIFFICULTY_ORDER: AuthoringDifficulty[] = ["easy", "medium", "hard"];

const MODEL_FIELDS = [
    "model_source",
    "model",
    "difficulty_source",
    "difficulty_model",
    "relevance_source",
    "relevance_model",
] as const;

function isCompleteModel(source: string, model: string): boolean {
    const parsed = parseModelSource(source);
    return parsed?.kind === "profile" || (parsed?.kind === "connection" && Boolean(model.trim()));
}

function getModelRequest(
    [source, model, difficultySource, difficultyModel, relevanceSource, relevanceModel]: readonly string[],
): JudgeCompatibilityRequest | null {
    if (
        !isCompleteModel(source, model) ||
        (!isInheritSource(difficultySource) && !isCompleteModel(difficultySource, difficultyModel)) ||
        (!isInheritSource(relevanceSource) && !isCompleteModel(relevanceSource, relevanceModel))
    ) {
        return null;
    }

    return {
        ...buildModelRequest(source, model),
        judges: buildJudgeSelections(
            { source: difficultySource, model: difficultyModel },
            { source: relevanceSource, model: relevanceModel },
        ),
    };
}

function compatibilityWarning(check: JudgeModelCompatibility | undefined, requestFailed: boolean) {
    if (requestFailed) return "Couldn’t check this model.";
    switch (check?.status) {
        case "fallback":
            return `This model can’t run this check. EdCraft will use the default (${check.model}).`;
        case "unknown":
            return "Model compatibility is unknown.";
        case "unavailable":
            return "This model can’t run this check. The default couldn’t be verified.";
    }
}

interface AuthorFormProps {
    capabilities: AuthoringCapabilities;
    selection?: MaterialAuthoringSelection | null;
}

export function AuthorForm({ capabilities, selection }: AuthorFormProps) {
    const navigate = useNavigate();
    const location = useLocation();
    const createJob = useCreateAuthoringJob();
    const [submitError, setSubmitError] = useState<string | null>(null);
    const summaryRef = useRef<HTMLDivElement>(null);

    const difficultyOptions = DIFFICULTY_ORDER.filter((difficulty) =>
        capabilities.difficulty_labels.includes(difficulty),
    );
    const domains = capabilities.enabled_domains;
    const defaultDomain = domains.includes("code") ? "code" : (domains[0] ?? "");
    const defaultDifficulty = difficultyOptions[0] ?? "easy";
    const connections = capabilities.connections ?? [];
    const profiles = capabilities.model_profiles;
    const relevanceDefaultLabel = capabilities.judge
        ? `Server override (${capabilities.judge.label})`
        : "Same as question model";
    const minDistractors = capabilities.min_distractors ?? 1;
    const maxDistractors = capabilities.max_distractors ?? 10;
    const defaultDistractors = capabilities.default_distractors ?? 3;
    const authoringSchema = useMemo(
        () => createAuthoringSchema(minDistractors, maxDistractors),
        [minDistractors, maxDistractors],
    );

    const state = location.state as { authoringPrefill?: Partial<AuthoringRetryPrefill> } | null;
    const prefill: Partial<AuthoringRetryPrefill> | undefined = selection ?? state?.authoringPrefill;
    const originalDomain = prefill?.domain;
    const originalDomainUnavailable = Boolean(originalDomain && !domains.includes(originalDomain));
    const prefilledPrompt =
        typeof prefill?.prompt === "string" ? prefill.prompt.slice(0, 4000) : "";
    const prefilledDifficulty =
        prefill?.difficulty && difficultyOptions.includes(prefill.difficulty)
            ? prefill.difficulty
            : defaultDifficulty;
    const prefilledDistractors =
        typeof prefill?.num_distractors === "number"
            ? Math.min(
                  maxDistractors,
                  Math.max(minDistractors, prefill.num_distractors),
              )
            : defaultDistractors;
    const initialSelection = resolveStoredModelSelection({
        connections,
        profiles,
        connectionId: prefill?.connection_id,
        profileId: prefill?.model_profile,
        model: prefill?.model,
    });
    const initialDifficultySelection = resolveStoredJudgeSelection({
        connections,
        profiles,
        selection: prefill?.judges?.difficulty,
    });
    const initialRelevanceSelection = resolveStoredJudgeSelection({
        connections,
        profiles,
        selection: prefill?.judges?.relevance,
    });
    const [authorMissing, setAuthorMissing] = useState(initialSelection.missing);
    const [difficultyMissing, setDifficultyMissing] = useState(
        initialDifficultySelection.missing,
    );
    const [relevanceMissing, setRelevanceMissing] = useState(
        initialRelevanceSelection.missing,
    );
    const [advancedOpen, setAdvancedOpen] = useState(
        initialSelection.missing ||
            initialDifficultySelection.missing ||
            initialRelevanceSelection.missing,
    );

    const form = useForm<AuthoringFormValues>({
        resolver: zodResolver(authoringSchema),
        defaultValues: {
            prompt: prefilledPrompt,
            domain: originalDomainUnavailable ? "" : (originalDomain ?? defaultDomain),
            difficulty: prefilledDifficulty,
            distractors: prefilledDistractors,
            model_source: initialSelection.source,
            model: initialSelection.model,
            difficulty_source: initialDifficultySelection.source,
            difficulty_model: initialDifficultySelection.model,
            relevance_source: initialRelevanceSelection.source,
            relevance_model: initialRelevanceSelection.model,
        },
    });
    const selectedDomain = form.watch("domain");
    const domain = domains.includes(selectedDomain) ? selectedDomain : "";
    const syllabusPrompts = capabilities.syllabus_prompts?.[domain];
    const modelFields = form.watch(MODEL_FIELDS);
    const modelRequest = domain && difficultyOptions.length ? getModelRequest(modelFields) : null;
    const hasManualModel = [modelRequest, modelRequest?.judges?.difficulty, modelRequest?.judges?.relevance]
        .some((role) => connections.some((connection) =>
            connection.id === role?.connection_id && connection.models.length === 0,
        ));
    const {
        isChecking: checkingCompatibility,
        isError: compatibilityFailed,
        result: checkedModels,
        shouldReview: shouldReviewCompatibility,
        refetch: checkCompatibilityAgain,
        confirmCurrentResult,
    } = useJudgeCompatibility(modelRequest, hasManualModel);
    const defaultAuthor = resolveModelSelection({ connections, profiles });
    function resetModels() {
        const defaults: Pick<AuthoringFormValues, typeof MODEL_FIELDS[number]> = {
            model_source: defaultAuthor.source, model: defaultAuthor.model,
            difficulty_source: INHERIT_SOURCE, difficulty_model: "",
            relevance_source: INHERIT_SOURCE, relevance_model: "",
        };
        for (const field of MODEL_FIELDS) {
            form.setValue(field, defaults[field], { shouldDirty: true });
        }
        form.clearErrors([...MODEL_FIELDS]);
        setAuthorMissing(false);
        setDifficultyMissing(false);
        setRelevanceMissing(false);
    }

    useEffect(() => {
        if (submitError) summaryRef.current?.focus();
    }, [submitError]);

    const onInvalid = (errors: FieldErrors<AuthoringFormValues>) => {
        setSubmitError("Check the highlighted fields and try again.");
        if (MODEL_FIELDS.some((field) => errors[field])) {
            setAdvancedOpen(true);
        }
    };

    const onSubmit = (values: AuthoringFormValues) => {
        if (!modelRequest || !checkedModels || createJob.isPending) return;
        if (!domains.includes(values.domain)) return;
        // Form validation is asynchronous, so the live selection can change while it runs.
        if (
            MODEL_FIELDS.some((field, index) =>
                values[field] !== modelFields[index] || form.getValues(field) !== modelFields[index],
            )
        ) {
            return;
        }
        if (!confirmCurrentResult()) return;

        setSubmitError(null);
        createJob.mutate(
            {
                domain: values.domain,
                ...(prefill?.materials ? { materials: prefill.materials } : {}),
                prompt: values.prompt,
                difficulty: values.difficulty,
                num_distractors: values.distractors,
                ...modelRequest,
            },
            {
                onSuccess: (job) => {
                    navigate(ROUTES.AI_AUTHORING_JOB(job.job_id), { replace: true });
                },
                onError: (error) => {
                    setSubmitError(
                        getAuthoringErrorMessage(error, "The question could not be started."),
                    );
                },
            },
        );
    };

    if (domains.length === 0) {
        return (
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle as="h2">Question creation is unavailable</CardTitle>
                </CardHeader>
                <CardContent>
                    <p className="text-sm text-muted-foreground">
                        Authoring is not enabled on this server.
                    </p>
                </CardContent>
            </Card>
        );
    }

    if (connections.length === 0 && profiles.length === 0) {
        return (
            <Card>
                <CardHeader className="pb-3">
                    <CardTitle as="h2">No question-writing model configured</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                        Add your own OpenAI or SocLaas connection to start authoring.
                        Your API key is encrypted and only used for your jobs.
                    </p>
                    <Button asChild>
                        <Link to={ROUTES.MODEL_CONNECTIONS}>Add a model connection</Link>
                    </Button>
                </CardContent>
            </Card>
        );
    }

    return (
        <Card className="@container/form">
            <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle as="h2">New question</CardTitle>
                    <Badge variant="outline">{domainInfo(domain).badge}</Badge>
                </div>
            </CardHeader>
            <CardContent>
                {submitError && (
                    <div ref={summaryRef} tabIndex={-1} className="mb-4">
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>The question could not be started</AlertTitle>
                            <AlertDescription>{submitError}</AlertDescription>
                        </Alert>
                    </div>
                )}

                {originalDomainUnavailable && !domain && (
                    <div className="mb-4">
                        <Alert>
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>{domainLabel(originalDomain)} authoring is unavailable.</AlertTitle>
                            <AlertDescription>Choose a domain and update the prompt to continue.</AlertDescription>
                        </Alert>
                    </div>
                )}

                {prefill && !selection && !submitError && (!originalDomainUnavailable || domain) && (
                    <div className="mb-4">
                        <Alert>
                            <RotateCcw className="h-4 w-4" />
                            <AlertTitle>Prefilled from your last request</AlertTitle>
                            <AlertDescription>
                                {prefill.materials
                                    ? "Your question settings and source excerpts are attached."
                                    : "Adjust anything, then create the question."}
                            </AlertDescription>
                        </Alert>
                    </div>
                )}

                {(authorMissing || difficultyMissing || relevanceMissing) && (
                    <div className="mb-4">
                        <Alert variant="destructive">
                            <AlertCircle className="h-4 w-4" />
                            <AlertTitle>Original model unavailable</AlertTitle>
                            <AlertDescription>
                                The original model is no longer available. Choose a model
                                before creating the question.
                            </AlertDescription>
                        </Alert>
                    </div>
                )}

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit, onInvalid)} noValidate>
                        <div className="space-y-5">
                            <div className="grid items-start gap-4 @3xl/form:grid-cols-2">
                                {(domains.length > 1 || originalDomainUnavailable || !domain) && (
                                    <FormField
                                        control={form.control}
                                        name="domain"
                                        render={({ field }) => (
                                            <FormItem>
                                                <FormLabel>Domain</FormLabel>
                                                <Select
                                                    value={domain}
                                                    onValueChange={field.onChange}
                                                    disabled={createJob.isPending}
                                                >
                                                    <FormControl>
                                                        <SelectTrigger className="w-full">
                                                            <SelectValue placeholder="Choose a domain" />
                                                        </SelectTrigger>
                                                    </FormControl>
                                                    <SelectContent>
                                                        {domains.map((domain) => (
                                                            <SelectItem
                                                                key={domain}
                                                                value={domain}
                                                            >
                                                                {domainLabel(domain)}
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                                <FormMessage />
                                            </FormItem>
                                        )}
                                    />
                                )}
                                <FormField
                                    control={form.control}
                                    name="distractors"
                                    render={({ field }) => (
                                        <FormItem>
                                            <FormLabel htmlFor="distractors">
                                                Wrong choices (distractors)
                                            </FormLabel>
                                            <FormControl>
                                                <Input
                                                    id="distractors"
                                                    type="number"
                                                    min={minDistractors}
                                                    max={maxDistractors}
                                                    step={1}
                                                    {...field}
                                                    onChange={(event) =>
                                                        field.onChange(
                                                            Number(event.target.value),
                                                        )
                                                    }
                                                />
                                            </FormControl>
                                            <FormDescription>
                                                {minDistractors}–{maxDistractors} wrong
                                                choices. The correct answer is added
                                                automatically.
                                            </FormDescription>
                                            <FormMessage />
                                        </FormItem>
                                    )}
                                />
                            </div>

                            <FormField
                                control={form.control}
                                name="prompt"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel>Prompt</FormLabel>
                                        <FormControl>
                                            <Textarea
                                                {...field}
                                                rows={6}
                                                maxLength={4000}
                                                className="min-h-40 resize-y"
                                                placeholder={domainInfo(domain).promptPlaceholder}
                                            />
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />

                            {prefill?.materials && <SourceExcerpts materials={prefill.materials} />}
                            {syllabusPrompts && Object.keys(syllabusPrompts).length > 0 && (
                                <label className="flex flex-col gap-2 text-sm">
                                    Add an H2 topic to the prompt
                                    <select
                                        value=""
                                        className="rounded-md border bg-background p-2"
                                        onChange={(event) => {
                                            const example = event.target.value;
                                            if (!example) return;
                                            const current = form.getValues("prompt").trim();
                                            const previous = Object.values(syllabusPrompts).find(
                                                (sample) => current === sample || current.startsWith(sample + "\n"),
                                            );
                                            const extra = previous
                                                ? current.slice(previous.length).trim()
                                                : current;
                                            form.setValue("prompt", [example, extra].filter(Boolean).join("\n"), {
                                                shouldDirty: true, shouldValidate: true,
                                            });
                                        }}
                                    >
                                        <option value="">Choose a syllabus section</option>
                                        {Object.entries(syllabusPrompts).map(([label, example]) => (
                                            <option key={label} value={example}>{label}</option>
                                        ))}
                                    </select>
                                </label>
                            )}

                            <FormField
                                control={form.control}
                                name="difficulty"
                                render={({ field }) => (
                                    <FormItem>
                                        <FormLabel id="difficulty-label">Difficulty</FormLabel>
                                        <FormControl>
                                            <RadioGroup
                                                value={field.value}
                                                onValueChange={field.onChange}
                                                aria-labelledby="difficulty-label"
                                                className="flex flex-wrap gap-4"
                                            >
                                                {difficultyOptions.map((difficulty) => (
                                                    <div
                                                        key={difficulty}
                                                        className="flex items-center gap-2"
                                                    >
                                                        <RadioGroupItem
                                                            id={`difficulty-${difficulty}`}
                                                            value={difficulty}
                                                        />
                                                        <Label
                                                            htmlFor={`difficulty-${difficulty}`}
                                                            className="font-normal"
                                                        >
                                                            {capitalize(difficulty)}
                                                        </Label>
                                                    </div>
                                                ))}
                                            </RadioGroup>
                                        </FormControl>
                                        <FormMessage />
                                    </FormItem>
                                )}
                            />
                        </div>

                        <div className="mt-6 border-t pt-4">
                            <div
                                id="judge-compatibility"
                                role="status"
                                className="mb-3 space-y-1 text-sm empty:mb-0"
                            >
                                {checkingCompatibility && (
                                    <p className="text-muted-foreground">Checking settings…</p>
                                )}
                                {shouldReviewCompatibility && <p>Settings checked. Submit again to continue.</p>}
                            </div>
                            <div className="flex flex-wrap items-center gap-4">
                                <Button
                                    type="submit"
                                    aria-describedby="judge-compatibility"
                                    disabled={
                                        createJob.isPending ||
                                        !domain ||
                                        difficultyOptions.length === 0 ||
                                        checkingCompatibility ||
                                        compatibilityFailed
                                    }
                                >
                                    {createJob.isPending ? (
                                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                                    ) : (
                                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                                    )}
                                    {createJob.isPending ? "Creating…" : "Create question"}
                                </Button>
                                {compatibilityFailed && (
                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => void checkCompatibilityAgain()}
                                    >
                                        Retry compatibility check
                                    </Button>
                                )}
                                <Button
                                    type="button"
                                    variant="link"
                                    className="h-auto p-0 text-sm"
                                    aria-expanded={advancedOpen}
                                    aria-controls="advanced-settings"
                                    onClick={() => setAdvancedOpen((open) => !open)}
                                >
                                    Advanced settings
                                </Button>
                            </div>
                        </div>

                        {advancedOpen && (
                            <div
                                id="advanced-settings"
                                className="@container/settings mt-4 space-y-4 rounded-lg border bg-muted/20 p-4"
                            >
                                <ModelPickerField
                                    form={form}
                                    connections={connections}
                                    profiles={profiles}
                                    sourceField="model_source"
                                    modelField="model"
                                    onMissingCleared={() => setAuthorMissing(false)}
                                    disabled={createJob.isPending}
                                />

                                <fieldset className="min-w-0 border-t pt-3">
                                    <legend className="pr-2 text-sm font-medium">Advisory checks</legend>
                                    <div className="grid items-start gap-4 @min-[36rem]/settings:grid-cols-2">
                                        <ModelPickerField
                                            form={form}
                                            connections={connections}
                                            profiles={profiles}
                                            warning={compatibilityWarning(checkedModels?.difficulty, compatibilityFailed)}
                                            sourceField="difficulty_source"
                                            modelField="difficulty_model"
                                            onMissingCleared={() => setDifficultyMissing(false)}
                                            disabled={createJob.isPending}
                                            idPrefix="difficulty-check"
                                            label="Difficulty check"
                                            allowInherit
                                        />
                                        <ModelPickerField
                                            form={form}
                                            connections={connections}
                                            profiles={profiles}
                                            warning={compatibilityWarning(checkedModels?.relevance, compatibilityFailed)}
                                            sourceField="relevance_source"
                                            modelField="relevance_model"
                                            onMissingCleared={() => setRelevanceMissing(false)}
                                            disabled={createJob.isPending}
                                            idPrefix="relevance-check"
                                            label="Relevance check"
                                            allowInherit
                                            inheritLabel={relevanceDefaultLabel}
                                        />
                                    </div>
                                </fieldset>

                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <Link
                                        to={ROUTES.MODEL_CONNECTIONS}
                                        className="inline-block text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                    >
                                        Manage connections
                                    </Link>
                                    <Button type="button" variant="outline" size="sm"
                                        onClick={resetModels} disabled={createJob.isPending}>
                                        Reset all
                                    </Button>
                                </div>
                            </div>
                        )}

                        {difficultyOptions.length === 0 && (
                            <p className="mt-2 text-sm text-destructive">
                                The server did not publish any difficulty options.
                            </p>
                        )}
                    </form>
                </Form>
            </CardContent>
        </Card>
    );
}
