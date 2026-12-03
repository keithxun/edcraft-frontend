import { useId } from "react";
import type { CalculationReview } from "../types";

export function CheckedCalculation({ calculation }: { calculation: CalculationReview }) {
    const headingId = useId();

    return (
        <section className="space-y-3 rounded-md border bg-muted/40 p-3" aria-labelledby={headingId}>
            <h3 className="font-semibold" id={headingId}>Checked calculation</h3>
            <dl className="space-y-3 break-words">
                <div>
                    <dt className="font-medium">Target</dt>
                    <dd>{calculation.target}</dd>
                </div>
                <div>
                    <dt className="font-medium">Givens</dt>
                    <dd>
                        <ul className="list-disc space-y-1 pl-5">
                            {calculation.givens.map((value, index) => <li key={index}>{value}</li>)}
                        </ul>
                    </dd>
                </div>
                {calculation.assumptions.length > 0 && (
                    <div>
                        <dt className="font-medium">Assumptions</dt>
                        <dd>
                            <ul className="list-disc space-y-1 pl-5">
                                {calculation.assumptions.map((note, index) => <li key={index}>{note}</li>)}
                            </ul>
                        </dd>
                    </div>
                )}
                <div>
                    <dt className="font-medium">Calculation steps</dt>
                    <dd>
                        <ol className="list-decimal space-y-1 pl-5">
                            {calculation.steps.map((step, index) => <li key={index}>{step}</li>)}
                        </ol>
                    </dd>
                </div>
                <div>
                    <dt className="font-medium">Computed answer</dt>
                    <dd>{calculation.answer}</dd>
                </div>
            </dl>
        </section>
    );
}
