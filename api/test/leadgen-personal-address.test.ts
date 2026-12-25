import { describe, expect, it } from "vitest";
import { personalRule } from "../src/public/leadgen/personal-address";

const site = "https://quotes.example/lg/home";

describe("D-0027 an address without personal data", () => {
  const { clean, holdsMail } = personalRule(["who"]);
  it.each(["email", "e-mail", "mail", "name", "first_name", "firstname", "fname", "last_name", "lastname", "lname", "phone", "dob", "birthday", "birth_year",
    "address", "street", "cell", "Cell_Phone", "msisdn", "WhatsApp", "SSN", "user_ssn", "EMAIL", "FirstName", "user_email", "user[phone]", "%65mail", "first%5Fname", "Who"])("leaves out ?%s=", name => {
    expect(clean(`${site}?utm_source=News%20Letter&${name}=Pat&step=2#top`)).toBe(`${site}?utm_source=News%20Letter&step=2#top`);
  });
  it.each(["em", "ph", "tel", "mobile"])("leaves out ?%s= only with a mail address or 7 digits or more (X96 (23))", name => {
    const at = (value: string) => `${site}?utm_source=x&${name}=${value}&step=2#top`, without = `${site}?utm_source=x&step=2#top`;
    for (const value of ["5551234", "%2B1%20(555)%20123-4567", "pat%40example.com"]) expect(clean(at(value)), value).toBe(without);
    for (const value of ["Pat", "555123", ""]) expect(clean(at(value)), value).toBe(at(value));
  });
  it.each([
    ["?email=pat%40example.com", ""], ["?a=1#email=pat%40example.com&tab=2", "?a=1#tab=2"], ["?a=1#first_name=Pat", "?a=1"], ["#/step?phone=555&tab=2", "#/step?tab=2"],
    ["#/step?phone=555", "#/step"], ["?ref=pat%40example.com&b=2", "?b=2"], ["?pat@example.com", ""], ["?utm_term=pat%40example.com&utm_source=x", "?utm_source=x"],
    // X96 (23): only the personal parameter is taken out, so the link itself stays.
    ["?next=https%3A%2F%2Fquotes.example%2F%3Ffirst_name%3DPat&b=2", "?next=https%3A%2F%2Fquotes.example%2F&b=2"], ["?a=100%&email=Pat&utm_source=x", "?a=100%&utm_source=x"],
  ])("makes %s to %s", (from, to) => { expect(clean(site + from)).toBe(site + to); });
  it.each(["?utm_source=News%20Letter&utm_campaign=a+b%2Fc&gclid=Cj0K-_x&gbraid=1&wbraid=2&fbclid=IwAR", "?plan_name=Gold&campaign_name=May&email_id=77&a=&&b=%E9&c", "?excel=1&cellar=2&session=3&lesson=4&fbclid=a?email=b", "?", "#", "?#", "?a=1#top", "?a=1#", ""])(
    "leaves %s letter for letter", rest => { expect(clean(site + rest)).toBe(site + rest); });
  // S0-0210: a mail address in the path, before the "@" of the host, and in relative and app links.
  it.each([
    ["https://quotes.example/thanks/pat@example.com/done?a=1", "https://quotes.example/thanks/done?a=1"], ["https://quotes.example/pat%2540example.com", "https://quotes.example"],
    ["https://pat@example.com/lg?a=1", "https://example.com/lg?a=1"], ["https://pat%40example.com:secret@example.com/lg", "https://example.com/lg"],
    ["/start?email=Pat&a=1", "/start?a=1"], ["/thanks/pat@example.com#top", "/thanks#top"], ["start?phone=555", "start"], ["?name=Pat", ""],
    ["quotes://open/pat@example.com?a=1", "quotes://open?a=1"], ["quotes://open?email=Pat&a=1", "quotes://open?a=1"], ["mailto:pat@example.com?subject=Hi", "mailto:?subject=Hi"],
    ["#/for/pat@example.com/step?a=1", "#/for/step?a=1"], ["https://quotes.example/a?utm_term=pat%2540example.com&b=2", "https://quotes.example/a?b=2"],
  ])("makes %s to %s", (from, to) => { expect(clean(from)).toBe(to); });
  it.each(["https://quotes.example/@home/x", "https://cdn.example/photo@2x.png", "https://cdn.example/npm/vue@3.2.1/dist?a=1", "/a//b/?x=1", "android-app://com.example.reader/", "quotes://open", "@home", "5 @ 10", "VW ID.3"])(
    "leaves %s letter for letter", address => { expect(clean(address)).toBe(address); });
  it.each(["pat@example.com", "write to pat@example.com today", "pat%40example.com", "pat%2540example.com", "Pat <pat.doe+x@mail.example.com>"])("sees the mail address in %s", text => { expect(holdsMail(text)).toBe(true); });
  it.each(["@home", "5 @ 10", "VW ID.3", "100% @ home.", "photo@2x.png", ""])("sees none in %j", text => { expect(holdsMail(text)).toBe(false); });
  it("gives an address it can't read back without its query", () => {
    expect(clean("https://quotes.example:port/lg?x=1#y")).toBe("https://quotes.example:port/lg");
  });
});
