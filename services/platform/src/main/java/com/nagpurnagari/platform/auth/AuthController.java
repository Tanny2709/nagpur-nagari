package com.nagpurnagari.platform.auth;

import com.nagpurnagari.platform.player.Player;
import com.nagpurnagari.platform.player.PlayerRepository;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Locale;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api")
public class AuthController {

    public record GuestLoginRequest(
            @NotBlank
            @Size(min = 3, max = 16)
            @Pattern(regexp = "^[\\p{L}\\p{N}_ .-]+$", message = "letters, numbers, space, _ . - only")
            String nickname) {
    }

    public record AuthResponse(String token, Instant expiresAt, Profile player) {
    }

    public record Profile(String id, String nickname, boolean guest, long coins) {
        static Profile of(Player p) {
            return new Profile(p.getId(), p.getNickname(), p.isGuest(), p.getCoins());
        }
    }

    private final PlayerRepository players;
    private final JwtService jwt;
    private final Set<String> blockedNames;

    public AuthController(PlayerRepository players, JwtService jwt, @Value("${nagari.names.blocked}") String[] blocked) {
        this.players = players;
        this.jwt = jwt;
        this.blockedNames = Stream.of(blocked).map(s -> s.trim().toLowerCase(Locale.ROOT)).collect(Collectors.toSet());
    }

    /** Guest mode for first play: nickname only. Phone OTP and Google sign-in come next. */
    @PostMapping("/auth/guest")
    public ResponseEntity<AuthResponse> guest(@Valid @RequestBody GuestLoginRequest req) {
        String nickname = req.nickname().trim();
        if (blockedNames.contains(nickname.toLowerCase(Locale.ROOT))) {
            throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "nickname not allowed");
        }
        Player player = players.save(Player.newGuest(nickname));
        String token = jwt.issue(player);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new AuthResponse(token, Instant.now().plus(jwt.ttl()), Profile.of(player)));
    }

    @GetMapping("/me")
    public Profile me(@RequestHeader(value = "Authorization", required = false) String authorization) {
        String token = authorization != null && authorization.startsWith("Bearer ") ? authorization.substring(7) : null;
        String playerId = token == null ? null : jwt.verify(token).map(c -> c.getSubject()).orElse(null);
        if (playerId == null) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED);
        }
        return players.findById(playerId)
                .map(Profile::of)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    }
}
