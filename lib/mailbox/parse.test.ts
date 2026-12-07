import { describe, expect, it } from "vitest";
import {
  cleanName,
  countryFromDomain,
  isAcademicDomain,
  keywordHit,
  parseAddress,
  parseAddressList,
  registrableDomain,
  salutationName,
  sameOrganisation,
  sentenceAt,
  stripQuoted,
  stripSignature,
} from "./parse";

describe("addresses", () => {
  it("parses names, quoted commas and bare addresses", () => {
    expect(parseAddress('"Doe, Jane" <Jane.Doe@cs.northfield.edu>')).toEqual({ name: "Doe, Jane", email: "Jane.Doe@cs.northfield.edu" });
    expect(parseAddress("sam.lee@uni-hollow.de")).toEqual({ name: null, email: "sam.lee@uni-hollow.de" });
    expect(parseAddress("not an address")).toBeNull();
    expect(parseAddressList('"Doe, Jane" <j@a.edu>, Sam <s@b.edu>,  c@c.edu').map((a) => a.email)).toEqual(["j@a.edu", "s@b.edu", "c@c.edu"]);
  });

  it("cleans display names", () => {
    expect(cleanName("Doe, Jane", "j@a.edu")).toBe("Jane Doe");
    expect(cleanName("j@a.edu", "j@a.edu")).toBeNull();
    expect(cleanName("Jane Doe (CS)", "j@a.edu")).toBe("Jane Doe");
  });

  it("knows domains", () => {
    expect(registrableDomain("cs.mcgill.ca")).toBe("mcgill.ca");
    expect(registrableDomain("cs.ox.ac.uk")).toBe("ox.ac.uk");
    expect(sameOrganisation("cs.northfield.edu", "www.northfield.edu")).toBe(true);
    expect(isAcademicDomain("cs.northfield.edu")).toBe(true);
    expect(isAcademicDomain("riverton.ac.uk")).toBe(true);
    expect(isAcademicDomain("uni-hollow.de")).toBe(true);
    expect(isAcademicDomain("gmail.com")).toBe(false);
    expect(isAcademicDomain("mila.quebec")).toBe(false);
    expect(isAcademicDomain("mila.quebec", ["mila.quebec"])).toBe(true);
    expect(countryFromDomain("northfield.edu")).toBe("US");
    expect(countryFromDomain("riverton.ac.uk")).toBe("GB");
    expect(countryFromDomain("uni-hollow.de")).toBe("DE");
    expect(countryFromDomain("example.com")).toBeNull();
  });
});

describe("text", () => {
  it("finds the salutation name", () => {
    expect(salutationName("Dear Prof. Jane Doe,\n\nI am")).toBe("Jane Doe");
    expect(salutationName("Dear Dr. Sam Lee,")).toBe("Sam Lee");
    expect(salutationName("Hello there")).toBeNull();
  });

  it("strips quoted replies", () => {
    const t = "Thanks, sounds good.\n\nOn Mon, Mar 2, 2026 at 10:00 AM Alex <a@b.c> wrote:\n> Dear Prof,\n> long text";
    expect(stripQuoted(t)).toBe("Thanks, sounds good.");
    expect(stripQuoted("Yes.\n-----Original Message-----\nFrom: x")).toBe("Yes.");
    expect(stripQuoted("Ok.\nFrom: Alex\nSent: Monday\nTo: y")).toBe("Ok.");
  });

  it("strips the signature but keeps the closing and the name", () => {
    const t = "Dear Prof. Doe,\n\nI am writing to ask about MSc positions in your lab this year.\n\nBest regards,\nAlex Student\nBSc Computer Engineering\n+1 555 0100";
    expect(stripSignature(t)).toBe("Dear Prof. Doe,\n\nI am writing to ask about MSc positions in your lab this year.\n\nBest regards,\nAlex Student");
    expect(stripSignature("Hi,\nText here.\n-- \nAlex\nPhone")).toBe("Hi,\nText here.");
  });

  it("matches keywords on word boundaries", () => {
    expect(keywordHit("Prospective MSc student", ["phd", "MSc"])).toBe("MSc");
    expect(keywordHit("A champhdog", ["phd"])).toBeNull();
    expect(keywordHit("a Master by Research place", ["Master by Research"])).toBe("Master by Research");
  });

  it("quotes the sentence around a match", () => {
    const flat = "Thanks for writing. I am not taking new students this year. Good luck.";
    expect(sentenceAt(flat, flat.indexOf("not taking"))).toBe("I am not taking new students this year.");
    expect(sentenceAt(flat, 0)).toBe("Thanks for writing.");
  });
});
