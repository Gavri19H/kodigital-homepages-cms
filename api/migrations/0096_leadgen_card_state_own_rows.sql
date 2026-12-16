-- 0096 (#27): a card's offer state no longer counts required fields that live on other cards.
-- Recompute stored 'incomplete' rows from the card's OWN stored mapping rows (same rule as rebuildDerivedIndexes):
-- an 'incomplete' row whose own rows are all 'complete' becomes 'complete'; every other row is not touched,
-- so a re-run changes 0 rows. 'invalid', 'selected' and 'complete' rows are never touched.
-- Guard: by the old rule an 'incomplete' row always had at least one own mapping row.
-- If any does not, the data is not what we expect, and nothing is changed.
UPDATE leadgen_section_available_offers
SET mapping_state = 'complete'
WHERE mapping_state = 'incomplete'
  AND NOT EXISTS (SELECT 1 FROM leadgen_section_answer_maps m
                  WHERE m.section_id = leadgen_section_available_offers.section_id
                    AND m.offer_id = leadgen_section_available_offers.offer_id
                    AND m.mapping_status <> 'complete')
  AND NOT EXISTS (
    SELECT 1 FROM leadgen_section_available_offers x
    WHERE x.mapping_state = 'incomplete'
      AND NOT EXISTS (SELECT 1 FROM leadgen_section_answer_maps m2
                      WHERE m2.section_id = x.section_id AND m2.offer_id = x.offer_id));
