#pragma once

#include <string>
#include <string_view>

namespace margelo::nitro::app::localassistantmodel {

// Keep in sync with src/domain/localModel/v3.ts. A null slot is only legal if
// another slot follows. The last value always has to be present.
inline const char* v31Grammar(std::string_view task) {
  static constexpr auto common = R"GBNF(
integer ::= [1-9] [0-9]{0,14}
amount ::= integer ("." [0-9]+)? | "0." "0"* [1-9] [0-9]*
category ::= [1-9] | "1" [0-4]
boolean ::= "true" | "false"
text ::= "\"" char (" "* char)* "\""
char ::= [^"\\\x00-\x20\x7f] | "\\" (["\\/bfnrt] | "u" [0-9a-fA-F]{4})
year ::= [1-9] [0-9]{3} | "0" [1-9] [0-9]{2} | "00" [1-9] [0-9] | "000" [1-9]
four ::= "0" [48] | [2468] [048] | [13579] [26]
leap ::= [0-9]{2} four | four "00"
day ::= "0" [1-9] | "1" [0-9] | "2" [0-8]
date ::= "\"" (year "-" (("02-" day) | (("0" [469] | "11") "-" (day | "29" | "30")) | (("0" [13578] | "1" [02]) "-" (day | "29" | "30" | "31"))) | leap "-02-29") "\""
)GBNF";

  if (task == "CHAT") {
    static const std::string chat = std::string(R"GBNF(root ::= "[" ("0" | movement | mark | debt | receivable | collect | transfer | query | balance | projection | upcoming | "13" | "14") "]"
movement ::= [12] "," amount m-category?
m-category ::= "," (category | (category | "null") m-title)
m-title ::= "," (text | (text | "null") m-date)
m-date ::= "," (date | (date | "null") m-paid)
m-paid ::= "," (boolean | (boolean | "null") m-pocket)
m-pocket ::= "," (text | (text | "null") "," frequency)
frequency ::= "\"" ("once" | "weekly" | "biweekly" | "semimonthly" | "monthly" | "semiannual" | "annual" | "monthly_buffer") "\""
mark ::= [34] "," (amount | "null") "," (category | "null") "," text m-date?
debt ::= "5," amount ("," (text | (text | "null") payment))?
payment ::= "," (amount | (amount | "null") "," date)
receivable ::= "6," amount ("," (text | (text | "null") due))?
due ::= "," (date | (date | "null") "," text)
collect ::= "7," (amount | "null") "," text ("," date)?
transfer ::= "8," amount ("," (text | (text | "null") destination))?
destination ::= "," (text | (text | "null") "," date)
query ::= "9," kind q-period?
kind ::= "\"" ("movements" | "breakdown" | "trend" | "events" | "yields" | "balance" | "projection" | "upcoming" | "debts" | "receivables") "\""
q-period ::= "," (period | (period | "null") q-direction)
q-direction ::= "," (direction | (direction | "null") q-category)
direction ::= "\"" ("expense" | "income") "\""
q-category ::= "," (category | (category | "null") q-scope)
q-scope ::= "," (scope | (scope | "null") q-compare)
scope ::= "\"" ("paid" | "registered" | "all") "\""
q-compare ::= "," (compare | (compare | "null") "," text)
compare ::= "\"" ("previous_period" | "same_period_last_year") "\""
balance ::= "10" ("," text)?
projection ::= "11" ("," (period | "null," horizon))?
horizon ::= [1-9] [0-9]? | [12] [0-9]{2} | "3" [0-5] [0-9] | "36" [0-5]
upcoming ::= "12" ("," period)?
period ::= "\"" ("today" | "yesterday" | "this_week" | "last_week" | "weekend" | "last_weekend" | "this_month" | "last_month" | "this_year" | "last_year" | "next_7_days" | "next_30_days" | "all_time") "\""
)GBNF") + common;
    return chat.c_str();
  }

  static constexpr auto tx = R"GBNF(
currency ::= "\"" ("COP" | "USD" | "EUR" | "OTHER") "\""
merchant ::= "," (text | (text | "null") tx-category)
tx-category ::= "," (category | (category | "null") tx-date)
)GBNF";
  if (task == "INBOX") {
    static const std::string inbox = std::string(R"GBNF(root ::= "[" ("0," [1-8] | transaction) "]"
transaction ::= ([1456] "," amount ",\"expense\"," | [237] "," amount ",\"income\",") currency merchant?
tx-date ::= "," (date | (date | "null") installment)
installment ::= "," (boolean | (boolean | "null") "," integer)
)GBNF") + tx + common;
    return inbox.c_str();
  }
  if (task == "RECEIPT") {
    static const std::string receipt = std::string(R"GBNF(root ::= "[" ("0," ("9" | "10" | "11") | transaction) "]"
transaction ::= ([1456] "," amount ",\"expense\"," | [23] "," amount ",\"income\",") currency merchant?
tx-date ::= "," date
)GBNF") + tx + common;
    return receipt.c_str();
  }
  return nullptr;
}

} // namespace margelo::nitro::app::localassistantmodel
