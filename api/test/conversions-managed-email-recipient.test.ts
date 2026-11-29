import { describe, expect, it } from "vitest";
import { managedEmailAddress } from "../src/admin/conversions/app/managed-email-recipient";

describe("Managed email recipient", () => {
  it("is the Connection public id at the intake domain", () => {
    expect(managedEmailAddress("0198F0AA-0000-7000-8000-00000000E001")).toBe("reports+0198f0aa-0000-7000-8000-00000000e001@in.kodigital.app");
    expect(managedEmailAddress("0198f0aa-0000-7000-8000-00000000e001", "reports.example.test")).toBe("reports+0198f0aa-0000-7000-8000-00000000e001@reports.example.test");
  });

  it("is withheld until a real public id exists", () => {
    for (const value of ["", "draft", "0198f0aa-0000-4000-8000-00000000e001"]) expect(managedEmailAddress(value)).toBeNull();
  });
});
