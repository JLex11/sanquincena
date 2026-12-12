#include "LlamaEngine.hpp"
#include <algorithm>
#include <fstream>
#include <iostream>
#include <string>
#include <sys/resource.h>
using namespace margelo::nitro::app::localassistantmodel;
int main(int argc, char **argv) {
  if (argc != 2)
    return 2;
  LlamaEngine engine;
  std::string system, error, line;
  std::getline(std::ifstream("v31.prompt"), system);
  std::ifstream file(argv[1]);
  if (system.empty() || !file || !engine.load("v31.gguf", 4, error)) {
    std::cerr << error;
    return 1;
  }
  engine.infer(system, "[CHAT] today=2026-12-11\nhola", 96, 12000, 5);
  while (std::getline(file, line)) {
    std::replace(line.begin(), line.end(), '\t', '\n');
    auto r = engine.infer(system, line, 96, 4500, 5);
    rusage usage{};
    getrusage(RUSAGE_SELF, &usage);
    std::replace(r.json.begin(), r.json.end(), '\n', ' ');
    std::cout << r.durationMs << "\t" << r.prefillMs << "\t" << r.decodeMs
              << "\t" << r.tokensGenerated << "\t" << r.prefixCacheHit << "\t"
              << usage.ru_maxrss << "\t" << r.ok << "\t" << r.error << "\t"
              << r.json << std::endl;
  }
}
