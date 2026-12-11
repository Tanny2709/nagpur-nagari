package com.nagpurnagari.platform.player;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;

@Entity
@Table(name = "players")
public class Player {

    @Id
    @Column(length = 36)
    private String id;

    @Column(nullable = false, length = 16)
    private String nickname;

    /** Guest accounts have no phone/Google identity yet; they can be upgraded later. */
    @Column(nullable = false)
    private boolean guest;

    @Column(nullable = false)
    private long coins;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    protected Player() {
    }

    public static Player newGuest(String nickname) {
        Player p = new Player();
        p.id = UUID.randomUUID().toString();
        p.nickname = nickname;
        p.guest = true;
        p.coins = 0;
        p.createdAt = Instant.now();
        return p;
    }

    public String getId() {
        return id;
    }

    public String getNickname() {
        return nickname;
    }

    public boolean isGuest() {
        return guest;
    }

    public long getCoins() {
        return coins;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }
}
