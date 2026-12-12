// Compile against the same llama.cpp revision as the app, then run
// jq -r '.task + "\t" + .output' data/v31/v31-eval.jsonl | ./check-v31-grammar model.gguf
#include "../../Modules/LocalAssistantModel/cpp/V31Grammar.hpp"
#include <llama.h>

#include <cmath>
#include <iostream>
#include <map>
#include <stdexcept>
#include <string>
#include <vector>

using margelo::nitro::app::localassistantmodel::v31Grammar;

static bool accepts(const llama_vocab* vocab, llama_sampler* sampler, const std::string& wire) {
  llama_sampler_reset(sampler);
  std::vector<llama_token> tokens(wire.size() + 8);
  const auto count = llama_tokenize(vocab, wire.data(), wire.size(), tokens.data(),
                                    tokens.size(), false, false);
  if (count < 0) throw std::runtime_error("Tokenization failed");
  tokens[count] = llama_vocab_eos(vocab);
  for (int i = 0; i <= count; ++i) {
    llama_token_data candidate{tokens[i], 0, 0};
    llama_token_data_array choices{&candidate, 1, -1, false};
    llama_sampler_apply(sampler, &choices);
    if (!std::isfinite(candidate.logit)) return false;
    if (i < count) llama_sampler_accept(sampler, tokens[i]);
  }
  return true;
}

int main(int argc, char** argv) {
  if (argc != 2 || v31Grammar("UNKNOWN") != nullptr) return 2;
  auto params = llama_model_default_params();
  params.vocab_only = true;
  auto* model = llama_model_load_from_file(argv[1], params);
  if (!model) return 2;
  const auto* vocab = llama_model_get_vocab(model);
  std::map<std::string, llama_sampler*> samplers;
  for (const auto* task : {"CHAT", "INBOX", "RECEIPT"}) {
    auto* sampler = llama_sampler_init_grammar(vocab, v31Grammar(task), "root");
    if (!sampler) return 2;
    samplers[task] = sampler;
  }
  int errors = 0, positives = 0, negatives = 0;
  auto check = [&](const std::string& task, const std::string& output, bool expected) {
    if (accepts(vocab, samplers.at(task), output) != expected) {
      std::cerr << "Mismatch " << task << " " << output << '\n';
      ++errors;
    }
    expected ? ++positives : ++negatives;
  };
  for (const auto* output : {"[0,2]", "[1]", "[1,0]", "[1,1,15]", "[1,1,null]",
                             R"([1,1,null,""])", R"([1,1,1,"Pago","2026-09-00"])",
                             R"([1,1,1,"Pago","1900-02-29"])", "[11,null,366]",
                             R"([11,"today",60])", "[3,3000]", "[1,100", "[9,1]"}) {
    check("CHAT", output, false);
  }
  check("INBOX", "[0,10]", false);
  check("INBOX", R"([1,1,"income","COP"])", false);
  check("INBOX", R"([1,1,"expense","COP",null,null,null,true,0])", false);
  check("RECEIPT", "[0,2]", false);
  check("RECEIPT", R"([7,1,"income","COP"])", false);
  check("RECEIPT", R"([1,1,"expense","COP",null,null,"2026-04-31"])", false);
  check("CHAT", R"([1,2,null,"Crédito \"A\"","2000-02-29",false])", true);
  check("CHAT", "[11,null,365]", true);
  check("INBOX", R"([1,0.5,"expense","USD",null,null,null,true,12])", true);
  check("RECEIPT", R"([3,4,"income","COP"])", true);
  std::string row;
  int rows = 0;
  while (std::getline(std::cin, row)) {
    const auto tab = row.find('\t');
    if (tab == std::string::npos) return 2;
    check(row.substr(0, tab), row.substr(tab + 1), true);
    ++rows;
  }
  for (const auto& entry : samplers) llama_sampler_free(entry.second);
  llama_model_free(model);
  std::cout << rows << " references, " << positives << " positive, " << negatives
            << " negative, " << errors << " mismatches\n";
  return errors == 0 && rows > 0 ? 0 : 1;
}
