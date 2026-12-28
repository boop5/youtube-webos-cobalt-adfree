// SPDX-License-Identifier: GPL-3.0-only
// Diagnostics for the Widevine CE CDM 17.x of webOS 24 and later (#276).
//
// Its C++ class differs from cdm.h, so no 16.x method may be called on it. LG's
// own libwidevine-wrapper.so implements the same abstract class (CobaltCdm) and
// exports both the vtable and the methods by name. Reading that vtable gives
// the real slot of each method on this very firmware. Nothing here is offered
// to the application, and no request, certificate or key is logged.
#ifndef STARBOARD_WEBOS_ARM_WIDEVINE_CE_CDM17_DIAGNOSTICS_H_
#define STARBOARD_WEBOS_ARM_WIDEVINE_CE_CDM17_DIAGNOSTICS_H_

#include <dirent.h>
#include <dlfcn.h>
#include <link.h>
#include <unistd.h>

#include <cstdint>
#include <cstdio>
#include <string>
#include <vector>

#include "cdm.h"

namespace ytaf_ce {

#ifndef YTAF_CE_TEST_WRAPPER
#define YTAF_CE_TEST_WRAPPER "/usr/lib/libwidevine-wrapper.so.1"
#endif

// Vtable of LG's CobaltCdm: mangled names by slot, "" where unknown.
inline std::vector<std::string> ReadCdm17Slots() {
  std::vector<std::string> slots;
  void* wrapper = dlopen(YTAF_CE_TEST_WRAPPER, RTLD_LAZY | RTLD_LOCAL);
  if (!wrapper) {
    const char* error = dlerror();
    std::fprintf(stderr, "[YTAF media] widevine-ce cdm17-wrapper unavailable %s\n",
                 error ? error : "");
    return slots;
  }
  auto** table = static_cast<void**>(dlsym(wrapper, "_ZTV9CobaltCdm"));
  Dl_info info{};
  const ElfW(Sym)* symbol = nullptr;
  if (!table || !dladdr1(table, &info, reinterpret_cast<void**>(
          const_cast<ElfW(Sym)**>(&symbol)), RTLD_DL_SYMENT) || !symbol) {
    std::fprintf(stderr, "[YTAF media] widevine-ce cdm17-wrapper no-vtable\n");
    return slots;
  }
  const size_t words = symbol->st_size / sizeof(void*);
  // Two words (offset to top, type info) come before the first method.
  for (size_t i = 2; i < words; ++i) {
    Dl_info method{};
    const bool named = table[i] && dladdr(table[i], &method) &&
        method.dli_sname && method.dli_saddr == table[i];
    slots.push_back(named ? method.dli_sname : "");
    std::fprintf(stderr, "[YTAF media] widevine-ce cdm17-slot %u %s\n",
                 static_cast<unsigned>(i - 2), named ? method.dli_sname : "-");
  }
  std::fflush(stderr);
  return slots;
}

inline int FindCdm17Slot(const std::vector<std::string>& slots, const char* name) {
  for (size_t i = 0; i < slots.size(); ++i)
    if (slots[i] == name) return static_cast<int>(i);
  return -1;
}

// Which device nodes this process may not open: the jail can show a node
// that the app's user has no rights to.
inline void LogDeviceAccess() {
  gid_t groups[64];
  const int count = getgroups(64, groups);
  std::string ids;
  for (int i = 0; i < count; ++i) ids += " " + std::to_string(groups[i]);
  std::fprintf(stderr, "[YTAF media] widevine-ce process uid=%u gid=%u groups=%s\n",
               static_cast<unsigned>(geteuid()), static_cast<unsigned>(getegid()), ids.c_str());
  std::string denied;
  int total = 0;
  if (DIR* dir = opendir("/dev/lg")) {
    while (dirent* entry = readdir(dir)) {
      if (entry->d_name[0] == '.') continue;
      ++total;
      const std::string path = std::string("/dev/lg/") + entry->d_name;
      if (access(path.c_str(), R_OK | W_OK) != 0) denied += std::string(" ") + entry->d_name;
    }
    closedir(dir);
  }
  std::fprintf(stderr, "[YTAF media] widevine-ce dev-lg nodes=%d denied=%s\n",
               total, denied.c_str());
  std::fprintf(stderr, "[YTAF media] widevine-ce dev-tee0 %s\n",
               access("/dev/tee0", F_OK) != 0 ? "missing" :
               access("/dev/tee0", R_OK | W_OK) == 0 ? "usable" : "denied");
  std::fflush(stderr);
}

// Runs on the CDM thread. Each step is logged before it is taken, so the log
// also names the step if the vendor library crashes.
inline void DiagnoseCdm17(void* library, widevine::Cdm::IEventListener* events,
                          widevine::Cdm::IStorage* storage, widevine::Cdm::IClock* clock,
                          widevine::Cdm::ITimer* timer) {
  using Cdm = widevine::Cdm;
  using Init = Cdm::Status (*)(Cdm::SecureOutputType, Cdm::IStorage*, Cdm::IClock*,
                               Cdm::ITimer*, Cdm::LogLevel);
  using Create = void* (*)(Cdm::IEventListener*, Cdm::IStorage*, bool);
  using StringCall = Cdm::Status (*)(void*, std::string*);
  const auto log = [](const char* step, int value) {
    std::fprintf(stderr, "[YTAF media] widevine-ce cdm17-%s %d\n", step, value);
    std::fflush(stderr);
  };
  const auto slots = ReadCdm17Slots();
  const int timer_slot = FindCdm17Slot(slots, "_ZN9CobaltCdm14onTimerExpiredEPv");
  const int request_slot = FindCdm17Slot(slots,
      "_ZN9CobaltCdm22getProvisioningRequestEPNSt7__cxx1112basic_stringIcSt11char_traitsIcESaIcEEE");
  const auto init = reinterpret_cast<Init>(dlsym(library,
      "_ZN8widevine3Cdm10initializeENS0_16SecureOutputTypeEPNS0_8IStorageEPNS0_6IClockEPNS0_6ITimerENS0_8LogLevelE"));
  const auto create = reinterpret_cast<Create>(dlsym(library,
      "_ZN8widevine3Cdm6createEPNS0_14IEventListenerEPNS0_8IStorageEb"));
  log("exports", (init ? 1 : 0) + (create ? 2 : 0));
  log("timer-slot", timer_slot);
  log("provisioning-slot", request_slot);
  if (!init || !create) return;
  log("initialize-begin", 0);
  const auto status = init(Cdm::kNoSecureOutput, storage, clock, timer, Cdm::kErrors);
  log("initialize-status", status);
  if (status != Cdm::kSuccess) return;
  log("create-begin", 0);
  void* cdm = create(events, storage, false);  // Kept until the process ends.
  log("create-ok", cdm != nullptr);
  // Only call by slot when the layout was read and its fixed first entry fits.
  if (!cdm || timer_slot != 0 || request_slot < 0) return;
  std::string request;
  log("provisioning-request-begin", 0);
  const auto call = reinterpret_cast<StringCall>((*static_cast<void***>(cdm))[request_slot]);
  const auto result = call(cdm, &request);
  // 0 with a nonempty request: the CDM reaches the TV's secure hardware.
  log("provisioning-request-status", result);
  log("provisioning-request-bytes", static_cast<int>(request.size()));
}

}  // namespace ytaf_ce

#endif  // STARBOARD_WEBOS_ARM_WIDEVINE_CE_CDM17_DIAGNOSTICS_H_
