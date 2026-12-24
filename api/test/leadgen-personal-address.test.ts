import { describe, expect, it } from "vitest";
import { personalAddressCleaner } from "../src/public/leadgen/personal-address";

const site = "https://quotes.example/lg/home";

describe("D-0027 an address without personal data", () => {
  const clean = personalAddressCleaner(["who"]);
  it.each(["email", "e-mail", "mail", "name", "first_name", "firstname", "fname", "last_name", "lastname", "lname", "phone", "tel", "dob", "birthday", "birth_year",
    "address", "street", "EMAIL", "FirstName", "user_email", "user[phone]", "%65mail", "first%5Fname", "Who"])("leaves out ?%s=", name => {
    expect(clean(`${site}?utm_source=News%20Letter&${name}=Pat&step=2#top`)).toBe(`${site}?utm_source=News%20Letter&step=2#top`);
  });
  it.each([
    ["?email=pat%40example.com", ""], ["?a=1#email=pat%40example.com&tab=2", "?a=1#tab=2"], ["?a=1#first_name=Pat", "?a=1"], ["#/step?phone=555&tab=2", "#/step?tab=2"],
    ["#/step?phone=555", "#/step"], ["?ref=pat%40example.com&b=2", "?b=2"], ["?pat@example.com", ""], ["?utm_term=pat%40example.com&utm_source=x", "?utm_source=x"],
    ["?next=https%3A%2F%2Fquotes.example%2F%3Ffirst_name%3DPat&b=2", "?b=2"], ["?a=100%&email=Pat&utm_source=x", "?a=100%&utm_source=x"],
  ])("makes %s to %s", (from, to) => { expect(clean(site + from)).toBe(site + to); });
  it.each(["?utm_source=News%20Letter&utm_campaign=a+b%2Fc&gclid=Cj0K-_x&gbraid=1&wbraid=2&fbclid=IwAR", "?plan_name=Gold&campaign_name=May&email_id=77&a=&&b=%E9&c", "?", "#", "?#", "?a=1#top", "?a=1#", ""])(
    "leaves %s letter for letter", rest => { expect(clean(site + rest)).toBe(site + rest); });
  it("gives an address it can't read back without its query", () => {
    expect(clean("https://quotes.example:port/lg?x=1#y")).toBe("https://quotes.example:port/lg");
  });
});
