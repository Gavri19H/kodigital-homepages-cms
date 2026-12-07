import { questionRuleFields, type RuleBuilderField } from "../../../../admin/leadgen/rule-fields";
import { fieldsOf } from "../../../../leadgen/answers";
import { flattenComponents } from "../../components/content-schema";
import { collectAnswerKeyClaims, foreignAnswerKeysIn } from "../../components/presets";
import { parseSectionComponents } from "../../config-dto";
import { answerVariableKey } from "./answer-key";

type SectionRow = { id: number; section_name: string; content_json: string | null };

function ruleFieldsByName(sections: readonly SectionRow[]) {
  return new Map(questionRuleFields(sections).map(field => [field.internal_field, field]));
}

export function answerQuestionsBySection<S extends SectionRow>(sections: readonly S[]) {
  const analyticsKeys = new Set<string>();
  const firstFields = ruleFieldsByName(sections);
  const groups = sections.map(section => {
    const nodes = parseSectionComponents(section.content_json ?? "");
    const claims = collectAnswerKeyClaims(nodes);
    const questions = [];
    const ruleFields: RuleBuilderField[] = [];
    let localFields: Map<string, RuleBuilderField> | undefined;
    for (const node of flattenComponents(nodes)) {
      if (!node || typeof node !== "object") continue;
      const fields = fieldsOf(node, foreignAnswerKeysIn(claims, node)).map(spec => {
        let rule = firstFields.get(spec.field);
        if (rule) {
          ruleFields.push(rule);
          firstFields.delete(spec.field);
        } else {
          // A different question can reuse this storage field in another section.
          localFields ??= ruleFieldsByName([section]);
          rule = localFields.get(spec.field);
        }
        return { spec, rule };
      });
      if (!fields.length) continue;
      const key = answerVariableKey(node);
      if (key && key === node.question_key) analyticsKeys.add(key);
      questions.push({ node, fields, key });
    }
    return { ...section, questions, ruleFields };
  });
  // An already picked analytics key wins even if its question is on a later screen.
  for (const { questions } of groups) {
    for (const question of questions) {
      if (question.key && question.key !== question.node.question_key && analyticsKeys.has(question.key)) question.key = undefined;
    }
  }
  return groups;
}
