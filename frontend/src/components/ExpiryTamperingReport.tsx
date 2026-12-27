import type { ExpiryTamperingResult } from "../lib/scanStore";

export function ExpiryTamperingReport({ analysis }: { readonly analysis: ExpiryTamperingResult }) {
  const suspiciousCharacter = analysis.suspicious_character;
  const expiryAssessment = analysis.expiry_assessment;
  return (
    <section className={`expiry-report expiry-report-${analysis.status}`}>
      <div className="expiry-report-heading">
        <div>
          <p className="eyebrow">Visual print inspection</p>
          <h3>Expiry-date tampering analysis</h3>
        </div>
        <strong>{analysis.status_label}</strong>
      </div>
      <dl className="expiry-measures">
        <div><dt>Expiry date detected</dt><dd>{analysis.expiry_date_detected ?? "Not localized by OCR"}</dd></div>
        <div><dt>Date localization</dt><dd>{analysis.date_localization_method?.replaceAll("_", " ") ?? "Original OCR"}</dd></div>
        <div>
          <dt>Use-by / expiry status</dt>
          <dd>{expiryAssessment?.status === "appears_expired"
            ? "Appears expired — confirm manually"
            : expiryAssessment?.status.replaceAll("_", " ") ?? "Not assessed by this report version"}</dd>
        </div>
        <div><dt>Visual assessment</dt><dd>{analysis.visual_assessment === "no_suspicious_visual_inconsistency"
          ? "No suspicious visual inconsistency detected"
          : analysis.visual_assessment.replaceAll("_", " ")}</dd></div>
        <div><dt>Font consistency</dt><dd>{analysis.font_consistency.status.replaceAll("_", " ")}</dd></div>
        <div><dt>Alignment consistency</dt><dd>{analysis.alignment_consistency.status.replaceAll("_", " ")}</dd></div>
        <div><dt>Character spacing</dt><dd>{analysis.character_spacing.status.replaceAll("_", " ")}</dd></div>
        <div><dt>Printing consistency</dt><dd>{analysis.printing_consistency.status.replaceAll("_", " ")}</dd></div>
        <div>
          <dt>Suspicious character</dt>
          <dd>{suspiciousCharacter
            ? `${suspiciousCharacter.character} (position ${suspiciousCharacter.position + 1})`
            : "None localized"}
          </dd>
        </div>
      </dl>
      <p className="expiry-disclaimer">
        {analysis.manual_verification_required
          ? "A human must verify this date against the original package. Visual analysis alone cannot establish tampering."
          : "No visual anomaly crossed the reporting thresholds. This result does not authenticate the product."}
      </p>
      {analysis.misprint_summary && (
        <p className={`expiry-date-alert ${analysis.misprint_detected ? "expiry-date-alert-appears_expired" : ""}`}>
          <strong>{analysis.misprint_detected ? "Misprint / overwriting check: " : "Print check: "}</strong>
          {analysis.misprint_summary}
        </p>
      )}
      {expiryAssessment && expiryAssessment.status !== "not_expired" && (
        <p className={`expiry-date-alert expiry-date-alert-${expiryAssessment.status}`}>
          {expiryAssessment.explanation}
        </p>
      )}
      {analysis.reasons.length > 0 && (
        <ol className="expiry-reasons">{analysis.reasons.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}</ol>
      )}
      {(analysis.suspicious_print_regions?.length ?? 0) > 0 && (
        <section className="expiry-overprint-review">
          <h4>Numbered print-review findings</h4>
          <ol className="expiry-reasons expiry-character-warnings">
            {analysis.suspicious_print_regions?.map((region, index) => (
              <li key={`${region.box.join("-")}-${index}`}>
                <b>Review item {index + 1} · Possible overprinting:</b>{" "}
                {region.reason}
                {region.component_area_px !== undefined && region.median_component_area_px !== undefined && (
                  <span>
                    {" "}Measured ink area: {region.component_area_px}px²; nearby component median: {region.median_component_area_px}px².
                  </span>
                )}
                {region.component_height_px !== undefined && region.median_component_height_px !== undefined && (
                  <span>
                    {" "}Height: {region.component_height_px}px; nearby character-component median: {region.median_component_height_px}px.
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
      {analysis.suspicious_characters.length > 0 && (
        <ol className="expiry-reasons expiry-character-warnings">
          {analysis.suspicious_characters.map((character) => (
            <li key={`${character.position}-${character.character}`}>
              <b>Digit {character.character} at position {character.position + 1}:</b>{" "}
              {character.reasons.join(" ")}
            </li>
          ))}
        </ol>
      )}
      <div className="expiry-reference">
        <strong>Reference comparison: {analysis.reference_comparison.status.replaceAll("_", " ")}</strong>
        <p>{analysis.reference_comparison.reason ?? "No reference comparison details were returned."}</p>
        {analysis.reference_comparison.reference?.reference_id && (
          <small>
            Verified reference {analysis.reference_comparison.reference.reference_id}
            {analysis.reference_comparison.reference.verified_at
              ? ` · ${analysis.reference_comparison.reference.verified_at}`
              : ""}
            {analysis.reference_comparison.reference.source
              ? ` · ${analysis.reference_comparison.reference.source}`
              : ""}
          </small>
        )}
        {analysis.reference_comparison.date_value_comparison && <small>{analysis.reference_comparison.date_value_comparison}</small>}
        {analysis.reference_comparison.date_value_differs && (
          <small>
            Detected date {analysis.reference_comparison.current_expiry_date ?? "unknown"} · reference date {analysis.reference_comparison.reference_expiry_date ?? "unknown"}
          </small>
        )}
        {analysis.reference_comparison.measurements && analysis.reference_comparison.measurements.length > 0 && (
          <ul className="expiry-reasons">
            {analysis.reference_comparison.measurements.map((measurement) => (
              <li key={measurement.measure}>
                {measurement.measure.replaceAll("_", " ")}: {measurement.current} vs {measurement.reference}
                {measurement.differs ? " (differs)" : " (within comparison threshold)"}
              </li>
            ))}
          </ul>
        )}
      </div>
      {analysis.heatmap_png_base64 && (
        <figure className="expiry-heatmap">
          <img src={`data:image/png;base64,${analysis.heatmap_png_base64}`} alt="Expiry-date region heatmap with suspicious characters highlighted" />
          <figcaption>Highlighted characters indicate measured inconsistencies, not proof of alteration.</figcaption>
        </figure>
      )}
      {analysis.character_measurements.length > 0 && (
        <details className="expiry-character-details">
          <summary>Character measurements · OCR confidence {analysis.ocr_confidence ?? "unavailable"}</summary>
          <div className="expiry-table-scroll">
            <table>
              <thead><tr><th>Digit</th><th>Position</th><th>Height</th><th>Stroke / height</th><th>Ink density</th><th>Contrast</th><th>Background texture</th></tr></thead>
              <tbody>
                {analysis.character_measurements.map((character, index) => (
                  <tr key={`${character.position}-${index}`}>
                    <td>{character.character}</td>
                    <td>{character.position + 1}</td>
                    <td>{character.height_px}px</td>
                    <td>{character.stroke_width_over_height}</td>
                    <td>{character.ink_density}</td>
                    <td>{character.contrast ?? "n/a"}</td>
                    <td>{character.background_texture_stddev ?? "n/a"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {analysis.font_consistency.observations?.map((observation) => <small key={observation}>{observation}</small>)}
        </details>
      )}
    </section>
  );
}
