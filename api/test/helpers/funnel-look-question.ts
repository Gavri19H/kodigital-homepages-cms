// T229.2 uses the Studio question. T334 separates the funnel name from the explanation.
export function lookQuestion(answer: (question: string) => boolean) {
  return { messages: {
    async confirmStep(step: { title: string; body: string }) {
      return answer(step.title + " " + step.body);
    },
  } };
}
