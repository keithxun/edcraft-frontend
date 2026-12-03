import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReviewQuestionPreview } from "../components/ReviewQuestionPreview";
import { getAuthoringPreview } from "../services/ai-authoring.service";
import type { AuthoringPreview } from "../types";
import { MAX_SEED } from "../validation";
import { mathQuestionInstance } from "./fixtures";

vi.mock("../services/ai-authoring.service", () => ({
    getAuthoringPreview: vi.fn(),
}));

const digest = "a".repeat(64);

// Both choice sets were captured from the unapproved wave-speed preview API.
function wavePreview(seed: number, question: string, options: string[]): AuthoringPreview {
    return {
        job_id: "wave-job",
        domain: "physics",
        artifact_id: "wave-artifact",
        artifact_sha256: digest,
        seed,
        question: {
            template_id: "physics.wave_speed",
            target: "h2_quantity",
            question,
            choices: options,
            answer: options[0],
            correct_index: 0,
            seed,
        },
    };
}

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

it("shows all numeric answer choices before approval and after randomizing", async () => {
    const first = wavePreview(
        0,
        "A progressive wave has frequency 2 Hz and wavelength 0.8 m. What is its propagation speed?",
        ["1.6 m/s", "2.8 m/s", "1.2 m/s", "2.5 m/s"],
    );
    const second = wavePreview(
        3,
        "A progressive wave has frequency 5 Hz and wavelength 0.4 m. What is its propagation speed?",
        ["2 m/s", "5.4 m/s", "4.6 m/s", "12.5 m/s"],
    );
    vi.mocked(getAuthoringPreview).mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <ReviewQuestionPreview
                jobId="wave-job"
                domain="physics"
                artifactSha256={digest}
                onStaleArtifact={vi.fn()}
            />
        </QueryClientProvider>,
    );
    for (const option of ["1.6 m/s", "2.8 m/s", "1.2 m/s", "2.5 m/s"]) {
        expect(await screen.findByText(option)).toBeInTheDocument();
    }
    expect(getAuthoringPreview).toHaveBeenCalledWith("wave-job", 0);

    vi.spyOn(Math, "random").mockReturnValue(3 / (MAX_SEED + 1));
    await userEvent.setup().click(screen.getByRole("button", { name: "Randomize" }));

    for (const option of ["2 m/s", "5.4 m/s", "4.6 m/s", "12.5 m/s"]) {
        expect(await screen.findByText(option)).toBeInTheDocument();
    }
    expect(getAuthoringPreview).toHaveBeenLastCalledWith("wave-job", 3);
    expect(screen.getByText("Seed 3")).toBeInTheDocument();
    expect(screen.queryByText("2.8 m/s")).not.toBeInTheDocument();
});

it("shows the teacher the derivative and every real root for the currently previewed Maths seed", async () => {
    const chainPreview = (seed: number, a: number): AuthoringPreview => {
        const equation = `x^3 - ${3 * a}*x^2`;
        const equationLatex = `x^3 - ${3 * a}x^2`;
        const answer = `{0, ${2 * a}}`;
        return {
            job_id: "tangents-job",
            domain: "math",
            artifact_id: "tangents-artifact",
            artifact_sha256: digest,
            seed,
            question: {
                ...mathQuestionInstance,
                seed,
                parameters: { a },
                equation,
                equation_latex: equationLatex,
                question: `Find all horizontal-tangent locations for f(x) = ${equation}.`,
                question_segments: [
                    { kind: "text", value: "Find all horizontal-tangent locations for " },
                    { kind: "math", value: equationLatex },
                ],
                choices: [answer, "{0}", "{-2}"],
                choices_latex: [`\\{0, ${2 * a}\\}`, "\\{0\\}", "\\{-2\\}"],
                answer,
                answer_latex: `\\{0, ${2 * a}\\}`,
                correct_index: 0,
                calculation_review: {
                    target: "Complete real root set",
                    givens: [equation],
                    assumptions: ["Solve over the real numbers."],
                    steps: [`Derivative: 3*x^2 - ${6 * a}*x`, `Real roots: ${answer}`],
                    answer,
                },
            },
        };
    };

    vi.mocked(getAuthoringPreview)
        .mockResolvedValueOnce(chainPreview(0, 1))
        .mockResolvedValueOnce(chainPreview(3, 2));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
        <QueryClientProvider client={client}>
            <ReviewQuestionPreview jobId="tangents-job" domain="math" artifactSha256={digest} onStaleArtifact={vi.fn()} />
        </QueryClientProvider>,
    );

    expect(await screen.findByText("Derivative: 3*x^2 - 6*x")).toBeVisible();
    expect(screen.getByText("Real roots: {0, 2}")).toBeVisible();
    expect(screen.getByRole("heading", { level: 3, name: /Find all horizontal-tangent locations/ }).querySelector(".katex")).not.toBeNull();

    vi.spyOn(Math, "random").mockReturnValue(3 / (MAX_SEED + 1));
    await userEvent.setup().click(screen.getByRole("button", { name: "Randomize" }));
    expect(await screen.findByText("Derivative: 3*x^2 - 12*x")).toBeVisible();
    expect(screen.getByText("Real roots: {0, 4}")).toBeVisible();
    expect(screen.queryByText("Real roots: {0, 2}")).not.toBeInTheDocument();
});
